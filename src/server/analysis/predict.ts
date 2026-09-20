/**
 * Runs the forecast: feature snapshot -> Jev -> typed Forecast.
 *
 * If no TypeSafe API key is configured (or the call fails) this falls back to
 * a transparent local heuristic built from the same features, so the app is
 * always useful and never silently pretends a model answered.
 */

import { type ScoreResponse, TypeSafeClient } from '@typesafe-ai/sdk'
import type { Candle, ChoiceAnswer, FeatureSnapshot, Forecast, ScoreAnswer } from '#/lib/types'
import { latestAtr } from './features'
import { clamp, roundTo as round } from '@rtorcato/js-common/numbers'
import { signalFromScore } from './policy'
import { buildQuestions } from './questions'

export function toScoreAnswer(res: ScoreResponse): ScoreAnswer {
	const legend = Object.fromEntries(
		Object.entries(res.legend as Record<string, unknown>).map(([k, v]) => [
			k,
			typeof v === 'string' ? v : JSON.stringify(v),
		])
	)
	return {
		score: round(res.score, 3),
		max: Object.keys(legend).length - 1,
		confidence: round(res.confidence, 3),
		legend,
	}
}

function localScore(value: number, max: number, confidence: number, legend: string[]): ScoreAnswer {
	return {
		score: round(clamp(value, 0, max), 3),
		max,
		confidence: round(confidence, 3),
		legend: Object.fromEntries(legend.map((l, i) => [String(i), l])),
	}
}

/**
 * Turn a direction probability and a conviction score into one -100..100 number.
 *
 * The direction probability alone is a poor signal: 0.55 with no conviction is
 * noise, 0.55 with high conviction is a real tilt. Multiplying the two keeps
 * low-evidence calls close to neutral, which is where they belong.
 */
export function composeSignal(
	upProbability: number,
	conviction: ScoreAnswer,
	drawdownRisk: ScoreAnswer
): number {
	const directional = (upProbability - 0.5) * 2 // -1..1
	const convictionWeight = conviction.max === 0 ? 0 : conviction.score / conviction.max
	const riskPenalty = drawdownRisk.max === 0 ? 0 : (drawdownRisk.score / drawdownRisk.max) * 0.25
	const raw = directional * (0.35 + 0.65 * convictionWeight) * (1 - riskPenalty)
	return round(clamp(raw * 100, -100, 100), 1)
}

export function buildProjection(
	lastPrice: number,
	atrAbs: number,
	horizonDays: number,
	upProbability: number,
	conviction: ScoreAnswer
) {
	// Volatility scales with the square root of time.
	const horizonAtr = atrAbs * Math.sqrt(horizonDays)
	const convictionWeight = conviction.max === 0 ? 0 : conviction.score / conviction.max
	const drift = (upProbability - 0.5) * 2 * convictionWeight * horizonAtr
	return {
		base: round(lastPrice + drift, 2),
		low: round(lastPrice + drift - horizonAtr, 2),
		high: round(lastPrice + drift + horizonAtr, 2),
		expectedMovePct: round(lastPrice === 0 ? 0 : (drift / lastPrice) * 100, 2),
	}
}

export interface PredictOptions {
	apiKey: string | null
	model?: string
	timeoutMs?: number
	/** Dimension findings from the deep pass, folded into the verdict state. */
	reviewContext?: unknown
}

export async function predict(
	features: FeatureSnapshot,
	candles: Candle[],
	options: PredictOptions
): Promise<Forecast> {
	const atrAbs = latestAtr(candles)
	if (!options.apiKey) {
		return heuristicForecast(features, atrAbs, [
			'No TYPESAFE_API_KEY configured - this is the local heuristic, not Jev.',
		])
	}

	const started = Date.now()
	try {
		const client = new TypeSafeClient({
			apiKey: options.apiKey,
			timeout: options.timeoutMs ?? 20_000,
			logLevel: 'error',
			...(options.model ? { defaultModel: options.model } : {}),
		})

		const questions = buildQuestions(features.horizonDays)
		// One call, nine questions: they all share the same state, and batching is
		// both cheaper and faster than nine round trips.
		const state = options.reviewContext
			? { chart: features, dimensionReview: options.reviewContext }
			: features
		const result = await client.systemOne({
			state: state as unknown as Record<string, never>,
			questions,
		})

		const a = result.answers
		const conviction = toScoreAnswer(a.conviction)
		const drawdownRisk = toScoreAnswer(a.drawdownRisk)
		const trendQuality = toScoreAnswer(a.trendQuality)
		const overextension = toScoreAnswer(a.overextension)

		const upProbability = round(a.direction.noul, 4)
		const signalScore = composeSignal(upProbability, conviction, drawdownRisk)
		const projection = buildProjection(
			features.price.last,
			atrAbs,
			features.horizonDays,
			upProbability,
			conviction
		)

		const toChoice = (r: {
			choice: string
			confidence: number
			probabilities: Readonly<Record<string, number>>
		}): ChoiceAnswer => ({
			choice: r.choice,
			confidence: round(r.confidence, 3),
			probabilities: Object.fromEntries(
				Object.entries(r.probabilities).map(([k, v]) => [k, round(v, 4)])
			),
		})

		return {
			symbol: features.symbol,
			asOf: features.asOf,
			horizonDays: features.horizonDays,
			engine: 'jev',
			model: result.model,
			upProbability,
			bigMoveProbability: round(a.bigMove.noul, 4),
			volumeConfirmsProbability: round(a.volumeConfirms.noul, 4),
			regime: toChoice(a.regime),
			resolution: toChoice(a.resolution),
			conviction,
			drawdownRisk,
			trendQuality,
			overextension,
			signalScore,
			signal: signalFromScore(signalScore),
			expectedMovePct: projection.expectedMovePct,
			projection: {
				low: projection.low,
				base: projection.base,
				high: projection.high,
			},
			usage: {
				inputTokens: result.usage.input_tokens,
				outputTokens: result.usage.output_tokens,
			},
			latencyMs: Date.now() - started,
			notes: [],
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error)
		return heuristicForecast(features, atrAbs, [
			`Jev call failed, showing the local heuristic instead: ${message}`,
		])
	}
}

// ---------------------------------------------------------------------------
// Local heuristic - deliberately simple and fully explainable
// ---------------------------------------------------------------------------

const CONVICTION_LEGEND = [
	'No edge at all - the evidence is a coin flip.',
	'Weak - one or two mild signals, easily overturned.',
	'Moderate - several indicators agree but with caveats.',
	'Strong - trend, momentum and volume all line up.',
]
const TREND_LEGEND = [
	'No trend - directionless chop.',
	'Emerging or ragged trend with frequent violations.',
	'Established trend with normal pullbacks.',
	'Textbook trend - orderly, persistent, respecting its moving averages.',
]
const EXTENSION_LEGEND = [
	'Deeply oversold - stretched far below its normal range.',
	'Modestly below fair value.',
	'Fairly valued within its recent range.',
	'Modestly extended above fair value.',
	'Deeply overbought - stretched far above its normal range.',
]
const RISK_LEGEND = [
	'Well supported - little room for a violent move against the position.',
	'Ordinary risk for this instrument.',
	'Elevated - thin support, expanding volatility or a crowded move.',
	'Fragile - a small catalyst could produce an outsized adverse move.',
]

export function heuristicForecast(
	features: FeatureSnapshot,
	atrAbs: number,
	notes: string[]
): Forecast {
	const { trend, momentum, volatility, volume, price } = features

	// Each vote is a bounded -1..1 opinion; the average becomes the tilt.
	const votes = [
		clamp(trend.priceVsSma20Pct / 5, -1, 1),
		clamp(trend.sma20VsSma50Pct / 4, -1, 1),
		clamp((momentum.rsi14 - 50) / 25, -1, 1),
		clamp(
			momentum.macdHistogram === 0
				? 0
				: Math.sign(momentum.macdHistogram) *
						Math.min(1, Math.abs(momentum.macdHistogram) / (atrAbs || 1)),
			-1,
			1
		),
		clamp(trend.slope20Pct * 8, -1, 1),
		clamp(price.changePct20d / 10, -1, 1),
		volume.onBalanceVolumeSlope20 === 'rising'
			? 0.5
			: volume.onBalanceVolumeSlope20 === 'falling'
				? -0.5
				: 0,
	]
	const tilt = votes.reduce((a, b) => a + b, 0) / votes.length

	// Agreement between the votes is the natural conviction proxy.
	const agreement =
		votes.filter((v) => Math.sign(v) === Math.sign(tilt) && v !== 0).length / votes.length
	const trendStrength = clamp(trend.adx14 / 40, 0, 1)
	const convictionRaw = clamp(agreement * 0.6 + trendStrength * 0.4, 0, 1) * 3

	const upProbability = round(clamp(0.5 + tilt * 0.35, 0.05, 0.95), 4)
	const conviction = localScore(convictionRaw, 3, 0.5, CONVICTION_LEGEND)
	const trendQuality = localScore(clamp(trend.adx14 / 12, 0, 3), 3, 0.5, TREND_LEGEND)
	const overextension = localScore(
		clamp(volatility.bollingerPercentB * 4, 0, 4),
		4,
		0.5,
		EXTENSION_LEGEND
	)
	const drawdownRisk = localScore(
		clamp(
			(volatility.volRatio20vs60 - 0.8) * 2 +
				(volatility.atr14Pct > 4 ? 1 : 0) +
				(features.drawdown.fromPeak60dPct < -10 ? 0.7 : 0),
			0,
			3
		),
		3,
		0.5,
		RISK_LEGEND
	)

	const regimeLabel =
		trend.adx14 > 25 && tilt > 0.15
			? 'strong_uptrend'
			: trend.adx14 > 25 && tilt < -0.15
				? 'strong_downtrend'
				: tilt > 0.05
					? 'weak_uptrend'
					: tilt < -0.05
						? 'weak_downtrend'
						: volatility.volRatio20vs60 > 1.4
							? 'volatile_whipsaw'
							: 'range_bound'

	const signalScore = composeSignal(upProbability, conviction, drawdownRisk)
	const projection = buildProjection(
		price.last,
		atrAbs,
		features.horizonDays,
		upProbability,
		conviction
	)

	const flat = (labels: string[], picked: string): Record<string, number> =>
		Object.fromEntries(
			labels.map((l) => [l, l === picked ? round(0.5, 4) : round(0.5 / (labels.length - 1), 4)])
		)

	const regimeLabels = [
		'strong_uptrend',
		'weak_uptrend',
		'range_bound',
		'weak_downtrend',
		'strong_downtrend',
		'volatile_whipsaw',
	]
	const resolutionLabels = ['continuation', 'stall', 'mean_reversion', 'sharp_reversal', 'breakout']
	const resolutionLabel =
		volatility.bollingerPercentB > 0.95 || volatility.bollingerPercentB < 0.05
			? 'mean_reversion'
			: trend.adx14 > 25
				? 'continuation'
				: volatility.bollingerBandwidthPct < 6
					? 'breakout'
					: 'stall'

	return {
		symbol: features.symbol,
		asOf: features.asOf,
		horizonDays: features.horizonDays,
		engine: 'heuristic',
		model: null,
		upProbability,
		bigMoveProbability: round(clamp(volatility.volRatio20vs60 * 0.35, 0.05, 0.9), 4),
		volumeConfirmsProbability: round(
			volume.onBalanceVolumeSlope20 === 'rising'
				? 0.7
				: volume.onBalanceVolumeSlope20 === 'falling'
					? 0.3
					: 0.5,
			4
		),
		regime: {
			choice: regimeLabel,
			confidence: 0.4,
			probabilities: flat(regimeLabels, regimeLabel),
		},
		resolution: {
			choice: resolutionLabel,
			confidence: 0.35,
			probabilities: flat(resolutionLabels, resolutionLabel),
		},
		conviction,
		drawdownRisk,
		trendQuality,
		overextension,
		signalScore,
		signal: signalFromScore(signalScore),
		expectedMovePct: projection.expectedMovePct,
		projection: {
			low: projection.low,
			base: projection.base,
			high: projection.high,
		},
		usage: null,
		latencyMs: 0,
		notes,
	}
}

/**
 * The staged review pipeline.
 *
 *   triage  ->  per-dimension deep pass  ->  verdict
 *
 * One flat call asking everything at once is the obvious design, and it is
 * worse. Triage decides which dimensions carry information, so the expensive
 * questions only get asked where there is something to answer; each dimension
 * then reasons over its own slice of state instead of the whole snapshot; and
 * the verdict sees what the dimensions found rather than raw numbers again.
 *
 * Cost stays bounded: 1 triage call + at most MAX_DIMENSIONS deep calls + 1
 * verdict call.
 */

import { roundTo as round } from '@rtorcato/js-common/numbers'
import { getUUIDv7 } from '@rtorcato/js-common/uuid'
import { TypeSafeClient } from '@typesafe-ai/sdk'
import type {
	Candle,
	DimensionId,
	DimensionReport,
	FeatureSnapshot,
	Finding,
	Stance,
	StockReview,
	TriageResult,
} from '#/lib/types'
import { DIMENSION_LABELS, DIMENSIONS } from '#/lib/types'
import {
	buildDimensionQuestions,
	buildTriageQuestions,
	DIMENSION_SPECS,
	horizonLabel,
} from './dimensions'
import { latestAtr } from './features'
import { MAX_DIMENSIONS, selectDimensions, severityLevel, USD_PER_INPUT_TOKEN } from './policy'
import { heuristicForecast, predict, toScoreAnswer } from './predict'
import { runRules } from './rules'

export interface ReviewOptions {
	apiKey: string | null
	model?: string
	timeoutMs?: number
	provider: string
}

interface UsageTally {
	inputTokens: number
	outputTokens: number
	calls: number
}

// UUIDv7 is time-ordered, so review ids sort chronologically in the store.
const newId = (): string => `rev_${getUUIDv7()}`

export async function runReview(
	features: FeatureSnapshot,
	candles: Candle[],
	options: ReviewOptions
): Promise<StockReview> {
	const started = Date.now()
	const ruleFindings = runRules(features)

	if (!options.apiKey) {
		return localReview(features, candles, ruleFindings, options, started, [
			'No Jev API key configured - this review is the local rule set and heuristic only.',
		])
	}

	try {
		const client = new TypeSafeClient({
			apiKey: options.apiKey,
			timeout: options.timeoutMs ?? 25_000,
			logLevel: 'error',
			...(options.model ? { defaultModel: options.model } : {}),
		})
		const label = horizonLabel(features.horizonDays)
		const usage: UsageTally = { inputTokens: 0, outputTokens: 0, calls: 0 }

		// --- Stage 1: triage -----------------------------------------------------
		const triageResult = await client.systemOne({
			state: triageState(features) as unknown as Record<string, never>,
			questions: buildTriageQuestions(label),
		})
		usage.inputTokens += triageResult.usage.input_tokens
		usage.outputTokens += triageResult.usage.output_tokens
		usage.calls += 1

		const ta = triageResult.answers
		const informative: Record<DimensionId, number> = {
			trend: round(ta.informative_trend.noul, 4),
			momentum: round(ta.informative_momentum.noul, 4),
			volatility: round(ta.informative_volatility.noul, 4),
			participation: round(ta.informative_participation.noul, 4),
			structure: round(ta.informative_structure.noul, 4),
		}
		const triage: TriageResult = {
			regime: {
				choice: ta.regime.choice,
				confidence: round(ta.regime.confidence, 3),
				probabilities: Object.fromEntries(
					Object.entries(ta.regime.probabilities).map(([k, v]) => [k, round(v, 4)])
				),
			},
			tradeable: round(ta.tradeable.noul, 4),
			opportunity: toScoreAnswer(ta.opportunity),
			informative,
		}

		const { selected, skipped } = selectDimensions(informative)

		// --- Stage 2: one focused call per selected dimension --------------------
		const examined = await Promise.all(
			selected.map(async (id) => {
				const spec = DIMENSION_SPECS[id]
				const result = await client.systemOne({
					state: spec.slice(features) as unknown as Record<string, never>,
					questions: buildDimensionQuestions(spec, label),
				})
				return { id, result }
			})
		)

		const reports = new Map<DimensionId, DimensionReport>()
		for (const { id, result } of examined) {
			usage.inputTokens += result.usage.input_tokens
			usage.outputTokens += result.usage.output_tokens
			usage.calls += 1

			const spec = DIMENSION_SPECS[id]
			const a = result.answers
			const severityAnswer = toScoreAnswer(a.severity)
			const stance = a.stance.choice as Stance
			const finding: Finding = {
				id: `jev:${id}`,
				dimension: id,
				source: 'jev',
				title: spec.mechanisms[a.mechanism.choice] ?? a.mechanism.choice,
				mechanism: a.mechanism.choice,
				mechanismConfidence: round(a.mechanism.confidence, 3),
				stance,
				stanceConfidence: round(a.stance.confidence, 3),
				severity: severityAnswer.score,
				severityMax: severityAnswer.max,
				severityConfidence: severityAnswer.confidence,
				reliability: round(a.reliability.noul, 4),
				level: severityLevel(severityAnswer.score, severityAnswer.max),
				evidence: spec.evidence(features),
			}
			reports.set(id, {
				dimension: id,
				label: DIMENSION_LABELS[id],
				informative: informative[id],
				examined: true,
				skippedReason: null,
				stance,
				findings: [finding, ...ruleFindings.filter((f) => f.dimension === id)],
			})
		}

		for (const { dimension, reason } of skipped) {
			const rules = ruleFindings.filter((f) => f.dimension === dimension)
			reports.set(dimension, {
				dimension,
				label: DIMENSION_LABELS[dimension],
				informative: informative[dimension],
				examined: false,
				skippedReason: reason,
				stance: dominantStance(rules),
				findings: rules,
			})
		}

		const dimensions = DIMENSIONS.map((id) => reports.get(id)).filter(
			(r): r is DimensionReport => !!r
		)

		// --- Stage 3: verdict, informed by what the deep pass found --------------
		const forecast = await predict(features, candles, {
			apiKey: options.apiKey,
			model: options.model,
			timeoutMs: options.timeoutMs,
			reviewContext: verdictContext(dimensions),
		})
		usage.calls += 1
		if (forecast.usage) {
			usage.inputTokens += forecast.usage.inputTokens
			usage.outputTokens += forecast.usage.outputTokens
		}

		return {
			id: newId(),
			symbol: features.symbol,
			asOf: features.asOf,
			createdAt: new Date().toISOString(),
			horizonDays: features.horizonDays,
			engine: forecast.engine,
			model: forecast.model,
			priceAtReview: features.price.last,
			provider: options.provider,
			triage,
			dimensions,
			forecast,
			usage: {
				...usage,
				estimatedCostUsd: round(usage.inputTokens * USD_PER_INPUT_TOKEN, 9),
			},
			latencyMs: Date.now() - started,
			notes: forecast.notes,
			outcome: null,
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error)
		return localReview(features, candles, ruleFindings, options, started, [
			`Jev review failed, falling back to the local rule set: ${message}`,
		])
	}
}

// ---------------------------------------------------------------------------

/** Triage sees a slimmed state - it only has to decide where to look. */
function triageState(f: FeatureSnapshot) {
	return {
		symbol: f.symbol,
		asOf: f.asOf,
		horizonDays: f.horizonDays,
		price: f.price,
		range: f.range,
		trend: f.trend,
		momentum: f.momentum,
		volatility: f.volatility,
		volume: f.volume,
		drawdown: f.drawdown,
		gaps: f.gaps,
	}
}

/** What the verdict stage is told about the deep pass. */
function verdictContext(dimensions: DimensionReport[]) {
	return dimensions
		.filter((d) => d.findings.length > 0)
		.map((d) => ({
			dimension: d.label,
			examined: d.examined,
			stance: d.stance,
			findings: d.findings.map((f) => ({
				source: f.source,
				finding: f.title,
				mechanism: f.mechanism,
				leans: f.stance,
				severity: `${f.severity.toFixed(2)} of ${f.severityMax}`,
				reliability: f.reliability,
			})),
		}))
}

function dominantStance(findings: Finding[]): Stance {
	let bull = 0
	let bear = 0
	for (const f of findings) {
		if (f.stance === 'bullish') bull += f.severity
		if (f.stance === 'bearish') bear += f.severity
	}
	if (bull > bear * 1.1) return 'bullish'
	if (bear > bull * 1.1) return 'bearish'
	return 'neutral'
}

/** The no-Jev path: deterministic rules plus the local heuristic verdict. */
function localReview(
	features: FeatureSnapshot,
	candles: Candle[],
	ruleFindings: Finding[],
	options: ReviewOptions,
	started: number,
	notes: string[]
): StockReview {
	const forecast = heuristicForecast(features, latestAtr(candles), notes)
	const informative = Object.fromEntries(
		DIMENSIONS.map((id) => [
			id,
			round(Math.min(0.95, 0.2 + 0.25 * ruleFindings.filter((f) => f.dimension === id).length), 4),
		])
	) as Record<DimensionId, number>

	const dimensions: DimensionReport[] = DIMENSIONS.map((id) => {
		const findings = ruleFindings.filter((f) => f.dimension === id)
		return {
			dimension: id,
			label: DIMENSION_LABELS[id],
			informative: informative[id],
			examined: false,
			skippedReason: 'Deep analysis needs a Jev API key.',
			stance: dominantStance(findings),
			findings,
		}
	})

	const opportunityScore = Math.min(3, ruleFindings.length * 0.6)
	return {
		id: newId(),
		symbol: features.symbol,
		asOf: features.asOf,
		createdAt: new Date().toISOString(),
		horizonDays: features.horizonDays,
		engine: 'heuristic',
		model: null,
		priceAtReview: features.price.last,
		provider: options.provider,
		triage: {
			regime: forecast.regime,
			tradeable: round(Math.min(0.9, 0.25 + ruleFindings.length * 0.12), 4),
			opportunity: {
				score: round(opportunityScore, 3),
				max: 3,
				confidence: 0.4,
				legend: {
					'0': 'Not at all - nothing is happening.',
					'1': 'Mild interest - one thing is mildly unusual.',
					'2': 'Worth reviewing - several conditions are notable.',
					'3': 'Demands attention - the chart is at a decision point.',
				},
			},
			informative,
		},
		dimensions,
		forecast,
		usage: null,
		latencyMs: Date.now() - started,
		notes,
		outcome: null,
	}
}

export { MAX_DIMENSIONS }

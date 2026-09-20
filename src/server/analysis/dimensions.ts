/**
 * The five review dimensions.
 *
 * Each one gets its OWN Jev call with its own narrow slice of the feature
 * snapshot. That matters: a question about volume answered while staring at
 * forty unrelated numbers is a worse question. Slicing the state is the
 * cheapest accuracy win available here.
 *
 * Every dimension answers the same four things, so the results compose:
 *   mechanism  - what is actually happening (choice)
 *   stance     - which way it leans (choice)
 *   severity   - how much it matters (ordered score)
 *   reliability- whether this reading can be trusted on THIS chart (noul)
 */

import { pick } from '@rtorcato/js-common/objects'
import { choice, noul, score } from '@typesafe-ai/sdk'
import type { DimensionId, Evidence, FeatureSnapshot } from '#/lib/types'

const STANCE_CRITERIA = {
	bullish: 'The evidence in this dimension favours a higher price.',
	bearish: 'The evidence in this dimension favours a lower price.',
	neutral: 'The evidence is balanced, absent or too noisy to lean on.',
} as const

const SEVERITY_CRITERIA = [
	'Background noise - would not change any decision.',
	'Worth noting, but not on its own.',
	'Materially affects the read on this chart.',
	'Dominant - this is the single most important thing happening here.',
] as const

export interface DimensionSpec {
	id: DimensionId
	title: string
	/** The narrow state slice this dimension reasons over. */
	slice: (f: FeatureSnapshot) => Record<string, unknown>
	/** Human-readable evidence shown beside the finding in the UI. */
	evidence: (f: FeatureSnapshot) => Evidence[]
	mechanisms: Record<string, string>
	severityInstruction: (horizon: string) => string
	reliabilityInstruction: string
}

const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`

export const DIMENSION_SPECS: Record<DimensionId, DimensionSpec> = {
	trend: {
		id: 'trend',
		title: 'Trend structure',
		slice: (f) => ({
			symbol: f.symbol,
			asOf: f.asOf,
			price: f.price,
			trend: f.trend,
		}),
		evidence: (f) => [
			{ label: 'Price vs 20-day avg', value: pct(f.trend.priceVsSma20Pct) },
			{ label: 'Price vs 50-day avg', value: pct(f.trend.priceVsSma50Pct) },
			{
				label: 'Price vs 200-day avg',
				value: f.trend.priceVsSma200Pct === null ? 'n/a' : pct(f.trend.priceVsSma200Pct),
			},
			{ label: 'ADX (14)', value: f.trend.adx14.toFixed(1) },
			{ label: '20-day slope', value: `${f.trend.slope20Pct.toFixed(3)}%/day` },
		],
		mechanisms: {
			intact_uptrend: 'Price holds above rising averages, higher highs and higher lows.',
			uptrend_losing_slope:
				'Still an uptrend, but the slope is flattening or averages are converging.',
			fresh_breakdown: 'Price has just lost a key moving average that previously held.',
			intact_downtrend: 'Price holds below falling averages, lower highs and lower lows.',
			downtrend_losing_slope: 'Still a downtrend, but selling pressure is easing.',
			fresh_breakout: 'Price has just reclaimed a key moving average it was below.',
			no_trend: 'Averages are tangled and flat - there is no trend to speak of.',
		},
		severityInstruction: (h) =>
			`How consequential is this trend condition for the direction of price over ${h}?`,
		reliabilityInstruction:
			'The trend reading here is trustworthy, rather than an artefact of a short, choppy or illiquid sample.',
	},

	momentum: {
		id: 'momentum',
		title: 'Momentum',
		slice: (f) => ({
			symbol: f.symbol,
			asOf: f.asOf,
			momentum: f.momentum,
			recentChanges: {
				changePct1d: f.price.changePct1d,
				changePct5d: f.price.changePct5d,
				changePct20d: f.price.changePct20d,
			},
		}),
		evidence: (f) => [
			{ label: 'RSI (14)', value: f.momentum.rsi14.toFixed(1) },
			{ label: 'MACD histogram', value: f.momentum.macdHistogram.toFixed(4) },
			{ label: 'Stochastic %K', value: f.momentum.stochasticK14.toFixed(1) },
			{ label: '10-day rate of change', value: pct(f.momentum.roc10Pct) },
			{
				label: 'Streak',
				value:
					f.momentum.consecutiveUpDays > 0
						? `${f.momentum.consecutiveUpDays} up days`
						: f.momentum.consecutiveDownDays > 0
							? `${f.momentum.consecutiveDownDays} down days`
							: 'none',
			},
		],
		mechanisms: {
			accelerating: 'Momentum is building in the direction of the move.',
			steady: 'Momentum is present and stable.',
			decelerating: 'The move continues but momentum is fading.',
			exhaustion: 'A stretched move with momentum rolling over - a classic exhaustion signature.',
			oversold_bounce_setup: 'Momentum is deeply oversold, the setup favours a bounce.',
			overbought_fade_setup: 'Momentum is deeply overbought, the setup favours a fade.',
			divergence: 'Price and momentum disagree - one is making new extremes and the other is not.',
		},
		severityInstruction: (h) =>
			`How consequential is this momentum condition for the direction of price over ${h}?`,
		reliabilityInstruction:
			'These momentum readings are meaningful here, rather than distorted by a gap, a thin tape or an extreme single session.',
	},

	volatility: {
		id: 'volatility',
		title: 'Volatility & risk',
		slice: (f) => pick(f, ['symbol', 'asOf', 'volatility', 'drawdown', 'gaps']),
		evidence: (f) => [
			{
				label: 'ATR (14)',
				value: `${f.volatility.atr14Pct.toFixed(2)}% of price`,
			},
			{
				label: 'Bollinger %B',
				value: f.volatility.bollingerPercentB.toFixed(3),
			},
			{
				label: 'Band width',
				value: `${f.volatility.bollingerBandwidthPct.toFixed(2)}%`,
			},
			{
				label: '20d vs 60d volatility',
				value: `${f.volatility.volRatio20vs60.toFixed(2)}x`,
			},
			{
				label: 'Drawdown from 60-day peak',
				value: pct(f.drawdown.fromPeak60dPct),
			},
		],
		mechanisms: {
			compression_squeeze:
				'Volatility has contracted sharply - a squeeze that usually resolves with an expansion.',
			expansion: 'Volatility is expanding right now; ranges are widening.',
			elevated_stable: 'Volatility is high but steady - large moves are normal here.',
			calm_stable: 'Volatility is low and steady; moves are orderly.',
			post_shock_decay: 'A volatility spike is decaying back toward normal.',
		},
		severityInstruction: (h) =>
			`How much does this volatility condition raise the risk of an outsized adverse move over ${h}?`,
		reliabilityInstruction:
			'The volatility picture is stable enough to act on, rather than dominated by one anomalous session.',
	},

	participation: {
		id: 'participation',
		title: 'Participation',
		slice: (f) => ({
			symbol: f.symbol,
			asOf: f.asOf,
			volume: f.volume,
			priceContext: {
				changePct5d: f.price.changePct5d,
				changePct20d: f.price.changePct20d,
			},
			recentBars: f.recentBars,
		}),
		evidence: (f) => [
			{
				label: 'Volume vs 20-day average',
				value: `${f.volume.ratioToAverage.toFixed(2)}x`,
			},
			{
				label: 'On-balance volume trend',
				value: f.volume.onBalanceVolumeSlope20,
			},
			{
				label: 'Share of volume on up days',
				value: `${Math.round(f.volume.upDayVolumeShare20 * 100)}%`,
			},
			{
				label: '20-day average volume',
				value: f.volume.average20.toLocaleString('en-US'),
			},
		],
		mechanisms: {
			accumulation: 'Volume concentrates on up days - buyers are absorbing supply.',
			distribution: 'Volume concentrates on down days - sellers are in control.',
			confirming_volume: 'Volume expands in the direction of the prevailing move.',
			non_confirming_volume: 'The move is happening on falling or unremarkable volume.',
			apathy: 'Volume is unremarkable in both directions - nobody is committed.',
		},
		severityInstruction: (h) =>
			`How much does this participation picture change the odds for price over ${h}?`,
		reliabilityInstruction:
			'Volume is a usable signal on this instrument, rather than too thin or too erratic to read.',
	},

	structure: {
		id: 'structure',
		title: 'Market structure',
		slice: (f) => pick(f, ['symbol', 'asOf', 'range', 'gaps', 'recentBars', 'weeklyCloses']),
		evidence: (f) => [
			{ label: '52-week high', value: f.range.high52w.toFixed(2) },
			{ label: '52-week low', value: f.range.low52w.toFixed(2) },
			{
				label: 'Position in 52-week range',
				value: `${Math.round(f.range.percentileIn52wRange * 100)}%`,
			},
			{ label: 'Distance from high', value: pct(f.range.distanceFromHighPct) },
			{
				label: 'Unfilled gap',
				value: f.gaps.unfilledGapUp ? 'up' : f.gaps.unfilledGapDown ? 'down' : 'none',
			},
		],
		mechanisms: {
			at_52w_high: 'Price is at or near the top of its 52-week range.',
			at_52w_low: 'Price is at or near the bottom of its 52-week range.',
			testing_resistance: 'Price is pressing against a level that has rejected it before.',
			testing_support: 'Price is testing a level that has held before.',
			mid_range: 'Price sits in the middle of its range with no nearby level.',
			base_building: 'Price is forming a tight base after a move.',
			climactic_move: 'A vertical, climactic move - the kind that ends rather than continues.',
		},
		severityInstruction: (h) =>
			`How much does the position of price within its structure matter for ${h}?`,
		reliabilityInstruction:
			'The levels implied by this history are well established, rather than drawn from too little data.',
	},
}

export function buildDimensionQuestions(spec: DimensionSpec, horizonLabel: string) {
	return {
		mechanism: choice(
			`Which single mechanism best describes the ${spec.title.toLowerCase()} in this state?`,
			spec.mechanisms
		),
		stance: choice(
			`Taking only this ${spec.title.toLowerCase()} evidence, which way does it lean for the next ${horizonLabel}?`,
			STANCE_CRITERIA
		),
		severity: score(spec.severityInstruction(horizonLabel), SEVERITY_CRITERIA),
		reliability: noul(spec.reliabilityInstruction, {
			true: 'The reading can be acted on.',
			false: 'The reading is unreliable on this chart and should be discounted.',
		}),
	}
}

export function buildTriageQuestions(horizonLabel: string) {
	return {
		regime: choice('Which regime best describes the current price structure?', {
			strong_uptrend: 'Higher highs and higher lows above rising averages, with a firm ADX.',
			weak_uptrend: 'Upward drift that is shallow, choppy or losing momentum.',
			range_bound: 'Oscillation inside a horizontal range with no directional edge.',
			weak_downtrend: 'Downward drift, choppy or slowly losing ground.',
			strong_downtrend: 'Lower highs and lower lows below falling averages.',
			volatile_whipsaw: 'Large moves both ways with no persistence.',
		}),
		tradeable: noul(
			'This chart contains a technically actionable setup, rather than featureless noise.',
			{
				true: 'There is a recognisable setup worth analysing.',
				false: 'Nothing here distinguishes this chart from random drift.',
			}
		),
		opportunity: score(
			`How much does this chart deserve a closer look for the next ${horizonLabel}?`,
			[
				'Not at all - nothing is happening.',
				'Mild interest - one thing is mildly unusual.',
				'Worth reviewing - several conditions are notable.',
				'Demands attention - the chart is at a decision point.',
			]
		),
		informative_trend: informativeQuestion(
			'moving-average structure, slope and trend strength',
			horizonLabel
		),
		informative_momentum: informativeQuestion(
			'rate of change, RSI, MACD and streaks',
			horizonLabel
		),
		informative_volatility: informativeQuestion(
			'range expansion, ATR, drawdown and gap risk',
			horizonLabel
		),
		informative_participation: informativeQuestion(
			'volume behaviour and accumulation versus distribution',
			horizonLabel
		),
		informative_structure: informativeQuestion(
			'position in the 52-week range, support and resistance',
			horizonLabel
		),
	}
}

function informativeQuestion(what: string, horizonLabel: string) {
	return noul(
		`The ${what} in this state is materially informative for the next ${horizonLabel}, rather than unremarkable.`,
		{
			true: 'This evidence is doing real work and deserves a close look.',
			false: 'This evidence is ordinary and would not change the conclusion.',
		}
	)
}

export function horizonLabel(horizonDays: number): string {
	return horizonDays === 1 ? 'trading session' : `${horizonDays} trading sessions`
}

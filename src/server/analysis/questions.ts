/**
 * The Jev question set.
 *
 * Jev is a "System One" model: it does not write prose, it answers typed
 * questions about a state and returns calibrated numbers. So the quality of
 * the analysis lives almost entirely in how these questions are phrased.
 *
 * Three rules shaped the set below:
 *   1. Every question is answerable from the feature snapshot alone - nothing
 *      here asks about news, earnings or anything Jev cannot see.
 *   2. Direction and conviction are asked separately. "Which way" and "how
 *      much should I trust it" are different questions, and collapsing them
 *      into one score is how naive models end up overconfident.
 *   3. Score rubrics are ordered and mutually exclusive, so the returned
 *      fractional score is meaningful (1.4 really does sit between level 1
 *      and level 2).
 */

import { choice, noul, score } from '@typesafe-ai/sdk'

export function buildQuestions(horizonDays: number) {
	const horizon =
		horizonDays === 1 ? 'the next trading session' : `the next ${horizonDays} trading sessions`

	return {
		direction: noul(
			`Judging only from the price and volume history in this state, the closing price after ${horizon} will be HIGHER than the most recent close.`,
			{
				true: 'Price closes above the current level at the end of the horizon.',
				false: 'Price closes at or below the current level at the end of the horizon.',
			}
		),

		bigMove: noul(
			`The absolute price move over ${horizon} will exceed one Average True Range (the atr14Pct field), in either direction.`,
			{
				true: 'An outsized move - volatility expansion, breakout or breakdown.',
				false: 'A move contained within normal recent volatility.',
			}
		),

		volumeConfirms: noul(
			'Recent volume confirms the current price direction rather than contradicting it.',
			{
				true: 'Volume expands on moves in the prevailing direction.',
				false: 'Volume is flat, falling, or heavier against the prevailing direction.',
			}
		),

		regime: choice('Which regime best describes the current price structure?', {
			strong_uptrend:
				'Price is making higher highs and higher lows, above rising moving averages, with a firm ADX.',
			weak_uptrend: 'Price drifts upward but the trend is shallow, choppy or losing momentum.',
			range_bound: 'Price oscillates inside a horizontal range with no directional edge.',
			weak_downtrend: 'Price drifts downward, choppy or slowly losing ground.',
			strong_downtrend:
				'Price is making lower highs and lower lows, below falling moving averages.',
			volatile_whipsaw:
				'Large moves in both directions with no persistence - high volatility, low trend quality.',
		}),

		resolution: choice(`How is the current setup most likely to resolve over ${horizon}?`, {
			continuation: 'The prevailing move extends in the same direction.',
			stall: 'The move loses steam and price consolidates sideways.',
			mean_reversion: 'Price pulls back toward its 20-day moving average.',
			sharp_reversal: 'Price turns decisively against the prevailing move.',
			breakout: 'Price escapes its recent range with a volatility expansion.',
		}),

		conviction: score(
			'How strong is the evidence in this price history for the direction you predicted? Judge only the weight of the technical evidence, not which way it points.',
			[
				'No edge at all - the evidence is a coin flip.',
				'Weak - one or two mild signals, easily overturned.',
				'Moderate - several indicators agree but with caveats.',
				'Strong - trend, momentum and volume all line up.',
			]
		),

		trendQuality: score('How clean and well-established is the current trend?', [
			'No trend - directionless chop.',
			'Emerging or ragged trend with frequent violations.',
			'Established trend with normal pullbacks.',
			'Textbook trend - orderly, persistent, respecting its moving averages.',
		]),

		overextension: score(
			'How overextended is price relative to its own recent range and moving averages?',
			[
				'Deeply oversold - stretched far below its normal range.',
				'Modestly below fair value.',
				'Fairly valued within its recent range.',
				'Modestly extended above fair value.',
				'Deeply overbought - stretched far above its normal range.',
			]
		),

		drawdownRisk: score(`How exposed is this setup to a sharp adverse move over ${horizon}?`, [
			'Well supported - little room for a violent move against the position.',
			'Ordinary risk for this instrument.',
			'Elevated - thin support, expanding volatility or a crowded move.',
			'Fragile - a small catalyst could produce an outsized adverse move.',
		]),
	}
}

export type StockQuestions = ReturnType<typeof buildQuestions>

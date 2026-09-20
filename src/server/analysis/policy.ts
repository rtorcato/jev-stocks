/**
 * Policy lives in code, not in prompts.
 *
 * Every threshold that turns a model number into a decision is here, in one
 * readable file you can edit without touching a single question. Jev supplies
 * judgement; this file supplies the boundaries.
 */

import type { DimensionId, FindingLevel, SignalLabel, Stance } from '#/lib/types'

/** A dimension gets a deep pass when triage rates it at least this informative. */
export const INFORMATIVE_THRESHOLD = 0.5

/** Always examine at least this many dimensions, even on a featureless chart. */
export const MIN_DIMENSIONS = 2

/** Never examine more than this - one Jev call each, so this bounds cost. */
export const MAX_DIMENSIONS = 4

/** Published Jev pricing: input tokens only, output is free. */
export const USD_PER_INPUT_TOKEN = 0.042 / 1_000_000

/** Severity (0..3) to a display level. */
export function severityLevel(severity: number, max: number): FindingLevel {
	const ratio = max === 0 ? 0 : severity / max
	if (ratio >= 0.8) return 'critical'
	if (ratio >= 0.55) return 'warning'
	if (ratio >= 0.3) return 'notable'
	return 'info'
}

/** Signal bands for the composed -100..100 score. */
export function signalFromScore(signalScore: number): SignalLabel {
	if (signalScore >= 45) return 'strong_buy'
	if (signalScore >= 15) return 'buy'
	if (signalScore <= -45) return 'strong_sell'
	if (signalScore <= -15) return 'sell'
	return 'neutral'
}

/**
 * A review is flagged for a human look when the model is confident but the
 * evidence disagrees with itself - the case where an automated read is most
 * likely to be wrong and most likely to be trusted anyway.
 */
export function needsHumanReview(input: {
	upProbability: number
	convictionRatio: number
	conflictingDimensions: number
	drawdownRatio: number
}): string | null {
	if (input.conflictingDimensions >= 2 && input.convictionRatio > 0.6) {
		return 'High conviction, but the dimensions disagree with each other.'
	}
	if (input.drawdownRatio >= 0.8 && Math.abs(input.upProbability - 0.5) > 0.15) {
		return 'A directional call on a setup rated fragile.'
	}
	return null
}

/** Rank dimensions by informativeness, then apply the min/max bounds. */
export function selectDimensions(informative: Record<DimensionId, number>): {
	selected: DimensionId[]
	skipped: Array<{ dimension: DimensionId; reason: string }>
} {
	const ranked = (Object.entries(informative) as Array<[DimensionId, number]>).sort(
		([, a], [, b]) => b - a
	)
	const selected: DimensionId[] = []
	const skipped: Array<{ dimension: DimensionId; reason: string }> = []

	for (const [dimension, probability] of ranked) {
		const wantsExamination = probability >= INFORMATIVE_THRESHOLD
		const underMinimum = selected.length < MIN_DIMENSIONS
		if ((wantsExamination || underMinimum) && selected.length < MAX_DIMENSIONS) {
			selected.push(dimension)
		} else {
			skipped.push({
				dimension,
				reason: wantsExamination
					? `Rated informative (${Math.round(probability * 100)}%) but capped at ${MAX_DIMENSIONS} deep passes.`
					: `Triage rated this only ${Math.round(probability * 100)}% informative right now.`,
			})
		}
	}
	return { selected, skipped }
}

export function stanceOf(bullish: number, bearish: number, neutral: number): Stance {
	const max = Math.max(bullish, bearish, neutral)
	if (max === bullish) return 'bullish'
	if (max === bearish) return 'bearish'
	return 'neutral'
}

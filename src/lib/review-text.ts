import type { StockReview } from './types'
import { SIGNAL_LABELS, fmtPct, fmtProbability, humanLabel } from './format'

/**
 * A review as plain text, for pasting into a trading journal or a message.
 *
 * Deliberately verbose about provenance: which engine answered, which findings
 * are arithmetic and which are model judgement, and that none of it is advice.
 */
export function reviewToText(review: StockReview): string {
	const { forecast } = review
	const horizon = review.horizonDays === 1 ? 'next session' : `next ${review.horizonDays} sessions`

	const lines: string[] = [
		`${review.symbol} - ${horizon} (as of ${review.asOf})`,
		`Engine: ${review.engine === 'jev' ? `Jev ${review.model ?? ''}`.trim() : 'local heuristic'}`,
		'',
		`Signal: ${SIGNAL_LABELS[forecast.signal]} (${forecast.signalScore > 0 ? '+' : ''}${forecast.signalScore})`,
		`Close higher: ${fmtProbability(forecast.upProbability)}`,
		`Move beyond 1 ATR: ${fmtProbability(forecast.bigMoveProbability)}`,
		`Conviction: ${forecast.conviction.score.toFixed(1)}/${forecast.conviction.max}`,
		`Drawdown risk: ${forecast.drawdownRisk.score.toFixed(1)}/${forecast.drawdownRisk.max}`,
		`Regime: ${humanLabel(forecast.regime.choice)} (${fmtProbability(forecast.regime.confidence)} confident)`,
		`Resolves as: ${humanLabel(forecast.resolution.choice)}`,
		`Projected range: ${forecast.projection.low} - ${forecast.projection.high} (base ${forecast.projection.base}, drift ${fmtPct(forecast.expectedMovePct)})`,
		'',
		'Findings:',
	]

	const findings = review.dimensions
		.flatMap((d) => d.findings.map((f) => ({ ...f, dimension: d.label })))
		.sort((a, b) => b.severity - a.severity)

	if (findings.length === 0) {
		lines.push('  (nothing notable)')
	} else {
		for (const f of findings) {
			const evidence = f.evidence.map((e) => `${e.label} ${e.value}`).join(', ')
			lines.push(
				`  [${f.level}] ${f.dimension}: ${f.title} - ${f.stance}, severity ${f.severity.toFixed(1)}/${f.severityMax} (${f.source === 'jev' ? 'Jev' : 'rule'})`
			)
			if (evidence) lines.push(`      ${evidence}`)
		}
	}

	if (review.notes.length > 0) {
		lines.push('', 'Notes:', ...review.notes.map((n) => `  - ${n}`))
	}

	lines.push('', 'Technical analysis of price history only. Not investment advice.')
	return lines.join('\n')
}

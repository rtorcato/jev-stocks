import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { fmtProbability, humanLabel, SIGNAL_LABELS } from '#/lib/format'
import type { ChoiceAnswer, ScoreAnswer, SignalLabel, Stance } from '#/lib/types'
import { cn } from '#/lib/utils'

/**
 * A probability distribution is a magnitude comparison, so it is drawn as a
 * labelled bar list rather than one stacked bar in seven hues. Every row is
 * directly labelled - identity never rests on colour.
 */
export function ProbabilityBars({
	distribution,
	selected,
	limit = 5,
	className,
}: {
	distribution: Record<string, number>
	selected?: string
	limit?: number
	className?: string
}) {
	const rows = Object.entries(distribution)
		.sort(([, a], [, b]) => b - a)
		.slice(0, limit)
	const max = Math.max(...rows.map(([, v]) => v), 0.0001)

	return (
		<ul className={cn('space-y-1.5', className)}>
			{rows.map(([label, value]) => {
				const isSelected = label === selected
				return (
					<li key={label} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
						<span
							className={cn(
								'text-xs',
								isSelected ? 'text-foreground font-medium' : 'text-muted-foreground'
							)}
						>
							{humanLabel(label)}
						</span>
						<span className="tnum text-xs font-medium">{fmtProbability(value)}</span>
						<div className="bg-muted col-span-2 h-1.5 overflow-hidden rounded-full">
							<div
								className={cn(
									'h-full rounded-full',
									isSelected ? 'bg-chart-1' : 'bg-muted-foreground/40'
								)}
								style={{ width: `${(value / max) * 100}%` }}
							/>
						</div>
					</li>
				)
			})}
		</ul>
	)
}

/** An ordered rubric: ticks per level, fill to the expected score. */
export function ScoreMeter({
	answer,
	label,
	invert = false,
	className,
}: {
	answer: ScoreAnswer
	label: string
	/** True when a high score is a bad thing (risk, overextension). */
	invert?: boolean
	className?: string
}) {
	const ratio = answer.max === 0 ? 0 : answer.score / answer.max
	// Positions of the rubric divisions, as percentages along the track.
	const tickPositions = Array.from(
		{ length: answer.max },
		(_, i) => ((i + 1) / (answer.max + 1)) * 100
	)
	const nearest = String(Math.round(answer.score))
	const description = answer.legend[nearest] ?? ''
	const fill = invert
		? ratio > 0.6
			? 'bg-bear'
			: 'bg-chart-3'
		: ratio > 0.6
			? 'bg-bull'
			: 'bg-chart-3'

	return (
		<div className={cn('space-y-1.5', className)}>
			<div className="flex items-baseline justify-between gap-3">
				<span className="text-sm font-medium">{label}</span>
				<span className="tnum text-muted-foreground text-xs">
					{answer.score.toFixed(1)} / {answer.max}
				</span>
			</div>
			<div className="bg-muted relative h-2 overflow-hidden rounded-full">
				<div
					className={cn('h-full rounded-full transition-all', fill)}
					style={{ width: `${ratio * 100}%` }}
				/>
				{tickPositions.map((left) => (
					<span
						key={left}
						aria-hidden
						className="bg-background absolute top-0 h-full w-0.5"
						style={{ left: `${left}%` }}
					/>
				))}
			</div>
			<p className="text-muted-foreground text-xs">{description}</p>
			<p className="text-muted-foreground/70 text-[11px]">
				Model confidence {fmtProbability(answer.confidence)}
			</p>
		</div>
	)
}

/**
 * The composed signal: a diverging scale with a neutral grey midpoint,
 * bearish on one side and bullish on the other. The number and the word are
 * both shown, so the colour is reinforcement rather than the message.
 */
export function SignalGauge({
	score,
	signal,
	className,
}: {
	score: number
	signal: SignalLabel
	className?: string
}) {
	const clamped = Math.max(-100, Math.min(100, score))
	const half = Math.abs(clamped) / 2
	const tone = clamped > 5 ? 'text-bull' : clamped < -5 ? 'text-bear' : 'text-muted-foreground'

	return (
		<div className={cn('space-y-2', className)}>
			<div className="flex items-baseline justify-between gap-3">
				<span className={cn('text-lg font-semibold', tone)}>{SIGNAL_LABELS[signal]}</span>
				<span className={cn('tnum text-lg font-semibold', tone)}>
					{clamped > 0 ? '+' : ''}
					{clamped.toFixed(0)}
				</span>
			</div>
			<div className="bg-muted relative h-2.5 overflow-hidden rounded-full">
				<span aria-hidden className="bg-border absolute left-1/2 top-0 h-full w-px" />
				<div
					className={cn(
						'absolute top-0 h-full',
						clamped >= 0 ? 'bg-bull left-1/2' : 'bg-bear right-1/2'
					)}
					style={{ width: `${half}%` }}
				/>
			</div>
			<div className="text-muted-foreground flex justify-between text-[11px]">
				<span>Bearish</span>
				<span>Neutral</span>
				<span>Bullish</span>
			</div>
		</div>
	)
}

export function StanceBadge({ stance }: { stance: Stance }) {
	const map: Record<Stance, { label: string; className: string }> = {
		bullish: {
			label: '▲ Bullish',
			className: 'bg-bull/12 text-bull border-bull/25',
		},
		bearish: {
			label: '▼ Bearish',
			className: 'bg-bear/12 text-bear border-bear/25',
		},
		neutral: {
			label: '● Neutral',
			className: 'bg-muted text-muted-foreground border-border',
		},
	}
	const { label, className } = map[stance]
	return (
		<span
			className={cn(
				'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
				className
			)}
		>
			{label}
		</span>
	)
}

export function ChoiceSummary({
	title,
	answer,
	limit,
}: {
	title: string
	answer: ChoiceAnswer
	limit?: number
}) {
	return (
		<div className="space-y-2">
			<div className="flex items-baseline justify-between gap-3">
				<span className="text-sm font-medium">{title}</span>
				<Tooltip>
					<TooltipTrigger asChild>
						<span className="text-muted-foreground cursor-help text-xs underline decoration-dotted">
							{fmtProbability(answer.confidence)} confident
						</span>
					</TooltipTrigger>
					<TooltipContent>
						Confidence is how concentrated the probability mass is across the options - not how
						often the model is right.
					</TooltipContent>
				</Tooltip>
			</div>
			<p className="text-base font-semibold">{humanLabel(answer.choice)}</p>
			<ProbabilityBars distribution={answer.probabilities} selected={answer.choice} limit={limit} />
		</div>
	)
}

/** A compact 60-point line. One series, so no legend; the label sits outside. */
export function Sparkline({
	values,
	className,
	width = 96,
	height = 28,
}: {
	values: number[]
	className?: string
	width?: number
	height?: number
}) {
	if (values.length < 2) return <span className="text-muted-foreground text-xs">-</span>
	const min = Math.min(...values)
	const max = Math.max(...values)
	const span = max - min || 1
	const step = width / (values.length - 1)
	const points = values
		.map((v, i) => `${(i * step).toFixed(2)},${(height - ((v - min) / span) * height).toFixed(2)}`)
		.join(' ')
	const rising = (values.at(-1) ?? 0) >= (values[0] ?? 0)

	return (
		<svg
			viewBox={`0 0 ${width} ${height}`}
			width={width}
			height={height}
			className={cn('overflow-visible', className)}
			role="img"
			aria-label={rising ? 'Rising over the period' : 'Falling over the period'}
		>
			<polyline
				points={points}
				fill="none"
				stroke={rising ? 'var(--color-bull)' : 'var(--color-bear)'}
				strokeWidth={1.5}
				strokeLinejoin="round"
				strokeLinecap="round"
			/>
		</svg>
	)
}

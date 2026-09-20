import { copyToClipboard, isClipboardApiAvailable } from '@rtorcato/browser-common/clipboard'
import {
	AlertTriangle,
	ClipboardCopy,
	ChevronDown,
	CircleDot,
	Info,
	Layers,
	ShieldAlert,
	Sparkles,
	Target,
} from 'lucide-react'
import * as React from 'react'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '#/components/ui/card'
import { Separator } from '#/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { fmtNumber, fmtPct, fmtPrice, fmtProbability, humanLabel } from '#/lib/format'
import { reviewToText } from '#/lib/review-text'
import type { DimensionReport, Finding, StockReview } from '#/lib/types'
import { DIMENSION_BLURBS } from '#/lib/types'
import { cn } from '#/lib/utils'
import {
	ChoiceSummary,
	ProbabilityBars,
	ScoreMeter,
	SignalGauge,
	StanceBadge,
} from './analysis-primitives'

const LEVEL_STYLES: Record<
	Finding['level'],
	{ badge: string; icon: React.ReactNode; label: string }
> = {
	critical: {
		badge: 'bg-bear/15 text-bear border-bear/30',
		icon: <ShieldAlert className="size-3.5" aria-hidden />,
		label: 'Critical',
	},
	warning: {
		badge: 'bg-chart-3/15 text-chart-3 border-chart-3/30',
		icon: <AlertTriangle className="size-3.5" aria-hidden />,
		label: 'Warning',
	},
	notable: {
		badge: 'bg-chart-1/12 text-chart-1 border-chart-1/25',
		icon: <CircleDot className="size-3.5" aria-hidden />,
		label: 'Notable',
	},
	info: {
		badge: 'bg-muted text-muted-foreground border-border',
		icon: <Info className="size-3.5" aria-hidden />,
		label: 'Info',
	},
}

function FindingRow({ finding }: { finding: Finding }) {
	const style = LEVEL_STYLES[finding.level]
	return (
		<li className="border-border/70 rounded-lg border p-3">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="flex min-w-0 items-start gap-2">
					<span
						className={cn(
							'mt-0.5 flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
							style.badge
						)}
					>
						{style.icon}
						{style.label}
					</span>
					<p className="text-sm font-medium">{finding.title}</p>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<StanceBadge stance={finding.stance} />
					<Badge
						variant={finding.source === 'jev' ? 'secondary' : 'outline'}
						className="text-[10px]"
					>
						{finding.source === 'jev' ? 'Jev' : 'Rule'}
					</Badge>
				</div>
			</div>

			<dl className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
				{finding.evidence.map((e) => (
					<div key={e.label} className="flex gap-1.5">
						<dt>{e.label}</dt>
						<dd className="tnum text-foreground font-medium">{e.value}</dd>
					</div>
				))}
			</dl>

			<div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
				<span className="tnum">
					Severity {finding.severity.toFixed(1)}/{finding.severityMax}
				</span>
				{finding.source === 'jev' ? (
					<>
						<span className="tnum">Reliability {fmtProbability(finding.reliability)}</span>
						<span className="tnum">
							Mechanism confidence {fmtProbability(finding.mechanismConfidence)}
						</span>
					</>
				) : (
					<span>Computed from the price data, no model involved</span>
				)}
			</div>
		</li>
	)
}

function DimensionCard({ report }: { report: DimensionReport }) {
	const [open, setOpen] = React.useState(report.examined)
	return (
		<Card className="gap-4 py-4">
			<CardHeader className="px-4">
				<button
					type="button"
					onClick={() => setOpen((v) => !v)}
					className="flex w-full items-start justify-between gap-3 text-left"
					aria-expanded={open}
				>
					<span className="min-w-0">
						<span className="flex flex-wrap items-center gap-2">
							<span className="font-semibold">{report.label}</span>
							<StanceBadge stance={report.stance} />
							{report.examined ? (
								<Badge variant="secondary" className="text-[10px]">
									Deep pass
								</Badge>
							) : (
								<Badge variant="outline" className="text-[10px]">
									Screened out
								</Badge>
							)}
						</span>
						<span className="text-muted-foreground mt-1 block text-xs">
							{DIMENSION_BLURBS[report.dimension]}
						</span>
					</span>
					<span className="flex shrink-0 items-center gap-2">
						<Tooltip>
							<TooltipTrigger asChild>
								<span className="tnum text-muted-foreground cursor-help text-xs underline decoration-dotted">
									{fmtProbability(report.informative)}
								</span>
							</TooltipTrigger>
							<TooltipContent>
								Triage rated this dimension {fmtProbability(report.informative)} likely to carry
								real information right now. Dimensions above 50% get their own analysis call.
							</TooltipContent>
						</Tooltip>
						<ChevronDown
							className={cn('size-4 transition-transform', open && 'rotate-180')}
							aria-hidden
						/>
					</span>
				</button>
			</CardHeader>

			{open ? (
				<CardContent className="px-4">
					{report.skippedReason ? (
						<p className="text-muted-foreground mb-3 text-xs">{report.skippedReason}</p>
					) : null}
					{report.findings.length === 0 ? (
						<p className="text-muted-foreground text-sm">Nothing notable in this dimension.</p>
					) : (
						<ul className="space-y-2">
							{report.findings.map((f) => (
								<FindingRow key={f.id} finding={f} />
							))}
						</ul>
					)}
				</CardContent>
			) : null}
		</Card>
	)
}

export function ReviewPanel({ review, currency }: { review: StockReview; currency: string }) {
	const { forecast, triage } = review
	const examined = review.dimensions.filter((d) => d.examined).length
	const allFindings = review.dimensions.flatMap((d) => d.findings)
	const topFindings = [...allFindings].sort((a, b) => b.severity - a.severity).slice(0, 4)

	return (
		<div className="space-y-4">
			{review.notes.length > 0 ? (
				<ul className="text-muted-foreground space-y-1 text-xs">
					{review.notes.map((n) => (
						<li key={n} className="flex gap-2">
							<Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
							{n}
						</li>
					))}
				</ul>
			) : null}

			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<Target className="size-4" aria-hidden />
						Verdict
					</CardTitle>
					<CardAction>
						<CopyReviewButton review={review} />
					</CardAction>
					<CardDescription>
						{forecast.horizonDays === 1
							? 'Next trading session'
							: `Next ${forecast.horizonDays} trading sessions`}{' '}
						·{' '}
						{review.engine === 'jev' ? `Jev (${review.model ?? 'jev-latest'})` : 'local heuristic'}
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-5">
					<SignalGauge score={forecast.signalScore} signal={forecast.signal} />

					<Separator />

					<div className="grid gap-4 sm:grid-cols-3">
						<Stat
							label="Close higher"
							value={fmtProbability(forecast.upProbability)}
							hint="Probability the close at the end of the horizon is above today's."
						/>
						<Stat
							label="Move beyond 1 ATR"
							value={fmtProbability(forecast.bigMoveProbability)}
							hint="Probability of an outsized move in either direction."
						/>
						<Stat
							label="Volume confirms"
							value={fmtProbability(forecast.volumeConfirmsProbability)}
							hint="Probability that volume supports the prevailing move."
						/>
					</div>

					<Separator />

					<div>
						<p className="mb-2 text-sm font-medium">Projected range</p>
						<div className="grid grid-cols-3 gap-2 text-center">
							<RangeCell label="Low" value={fmtPrice(forecast.projection.low, currency)} />
							<RangeCell
								label="Base"
								value={fmtPrice(forecast.projection.base, currency)}
								emphasis
							/>
							<RangeCell label="High" value={fmtPrice(forecast.projection.high, currency)} />
						</div>
						<p className="text-muted-foreground mt-2 text-xs">
							Centred on {fmtPct(forecast.expectedMovePct)} expected drift, one ATR wide either side
							and scaled by the square root of the horizon. A range, not a target.
						</p>
					</div>

					<Separator />

					<div className="grid gap-5 sm:grid-cols-2">
						<ScoreMeter answer={forecast.conviction} label="Conviction" />
						<ScoreMeter answer={forecast.trendQuality} label="Trend quality" />
						<ScoreMeter answer={forecast.overextension} label="Overextension" invert />
						<ScoreMeter answer={forecast.drawdownRisk} label="Drawdown risk" invert />
					</div>

					<Separator />

					<div className="grid gap-5 sm:grid-cols-2">
						<ChoiceSummary title="Regime" answer={forecast.regime} limit={4} />
						<ChoiceSummary title="How it resolves" answer={forecast.resolution} limit={4} />
					</div>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<Layers className="size-4" aria-hidden />
						Triage
					</CardTitle>
					<CardDescription>
						A cheap first pass that decides where the deep analysis is worth spending. {examined} of{' '}
						{review.dimensions.length} dimensions got their own call.
					</CardDescription>
				</CardHeader>
				<CardContent className="grid gap-5 sm:grid-cols-2">
					<div className="space-y-5">
						<Stat
							label="Actionable setup"
							value={fmtProbability(triage.tradeable)}
							hint="Probability this chart has a recognisable setup rather than featureless drift."
						/>
						<ScoreMeter answer={triage.opportunity} label="Deserves a look" />
					</div>
					<div className="space-y-2">
						<p className="text-sm font-medium">Dimension informativeness</p>
						<ProbabilityBars distribution={triage.informative} limit={5} />
						<p className="text-muted-foreground text-xs">
							Dimensions above 50% get their own focused Jev call; the rest are screened out.
						</p>
					</div>
				</CardContent>
			</Card>

			{topFindings.length > 0 ? (
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<Sparkles className="size-4" aria-hidden />
							Most significant findings
						</CardTitle>
						<CardDescription>Ranked by severity across every dimension.</CardDescription>
					</CardHeader>
					<CardContent>
						<ul className="space-y-2">
							{topFindings.map((f) => (
								<FindingRow key={f.id} finding={f} />
							))}
						</ul>
					</CardContent>
				</Card>
			) : null}

			<div className="space-y-3">
				<h2 className="text-sm font-semibold tracking-tight">By dimension</h2>
				{review.dimensions.map((d) => (
					<DimensionCard key={d.dimension} report={d} />
				))}
			</div>

			{review.usage ? (
				<p className="text-muted-foreground text-xs">
					{review.usage.calls} Jev calls · {fmtNumber(review.usage.inputTokens, 0)} input tokens ·
					about ${review.usage.estimatedCostUsd.toFixed(5)} · {fmtNumber(review.latencyMs, 0)}ms
				</p>
			) : null}
		</div>
	)
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
	return (
		<div>
			<Tooltip>
				<TooltipTrigger asChild>
					<p className="text-muted-foreground cursor-help text-xs underline decoration-dotted">
						{label}
					</p>
				</TooltipTrigger>
				<TooltipContent>{hint}</TooltipContent>
			</Tooltip>
			<p className="tnum mt-0.5 text-2xl font-semibold">{value}</p>
		</div>
	)
}

function RangeCell({
	label,
	value,
	emphasis,
}: {
	label: string
	value: string
	emphasis?: boolean
}) {
	return (
		<div
			className={cn('rounded-lg border px-2 py-2', emphasis && 'border-chart-1/40 bg-chart-1/5')}
		>
			<p className="text-muted-foreground text-[11px]">{label}</p>
			<p className={cn('tnum text-sm font-semibold', emphasis && 'text-chart-1')}>{value}</p>
		</div>
	)
}

export { humanLabel }

function CopyReviewButton({ review }: { review: StockReview }) {
	const [copied, setCopied] = React.useState(false)
	if (!isClipboardApiAvailable()) return null
	return (
		<Button
			variant="ghost"
			size="sm"
			onClick={async () => {
				if (await copyToClipboard(reviewToText(review))) {
					setCopied(true)
					setTimeout(() => setCopied(false), 2000)
				}
			}}
		>
			<ClipboardCopy className="size-4" aria-hidden />
			{copied ? 'Copied' : 'Copy'}
		</Button>
	)
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { RefreshCw, Trash2 } from 'lucide-react'
import {
	Bar,
	BarChart,
	CartesianGrid,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip as RTooltip,
	XAxis,
	YAxis,
} from 'recharts'
import { toast } from 'sonner'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '#/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { loadCalibration, loadReviews, removeReview, settleReviews } from '#/fn/reviews'
import { directionClass, fmtPct, fmtProbability, SIGNAL_SHORT } from '#/lib/format'
import type { CalibrationSummary, StockReview } from '#/lib/types'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/reviews')({
	component: ReviewsPage,
	loader: async () => ({
		reviews: await loadReviews({ data: {} }),
		calibration: await loadCalibration(),
	}),
})

function ReviewsPage() {
	const initial = Route.useLoaderData()
	const queryClient = useQueryClient()

	const reviews = useQuery({
		queryKey: ['reviews', 'all'],
		queryFn: () => loadReviews({ data: {} }),
		initialData: initial.reviews,
		staleTime: 30_000,
	})

	const calibration = useQuery({
		queryKey: ['calibration'],
		queryFn: () => loadCalibration(),
		initialData: initial.calibration,
		staleTime: 30_000,
	})

	const settle = useMutation({
		mutationFn: () => settleReviews(),
		onSuccess: async (result) => {
			toast.success(
				result.resolved === 0
					? `Nothing to settle yet - ${result.stillPending} still inside their horizon`
					: `Settled ${result.resolved} review${result.resolved === 1 ? '' : 's'}`
			)
			await queryClient.invalidateQueries({ queryKey: ['reviews'] })
			await queryClient.invalidateQueries({ queryKey: ['calibration'] })
		},
		onError: (error: Error) => toast.error(error.message),
	})

	const remove = useMutation({
		mutationFn: (id: string) => removeReview({ data: { id } }),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ['reviews'] })
			await queryClient.invalidateQueries({ queryKey: ['calibration'] })
		},
	})

	const cal = calibration.data

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<h1 className="text-2xl font-semibold tracking-tight">Reviews & calibration</h1>
					<p className="text-muted-foreground mt-1 text-sm">
						Every review is saved with the probability it asserted. Once its horizon elapses the
						outcome is settled against real closes and scored.
					</p>
				</div>
				<Button
					variant="outline"
					size="sm"
					onClick={() => settle.mutate()}
					disabled={settle.isPending}
				>
					<RefreshCw className={cn('size-4', settle.isPending && 'animate-spin')} aria-hidden />
					Settle outcomes
				</Button>
			</div>

			<CalibrationCards summary={cal} />

			<Card>
				<CardHeader>
					<CardTitle>History</CardTitle>
					<CardDescription>Newest first. Settled rows show what actually happened.</CardDescription>
				</CardHeader>
				<CardContent>
					{reviews.data.length === 0 ? (
						<p className="text-muted-foreground py-8 text-center text-sm">
							No reviews yet. Open a symbol and run one.
						</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Symbol</TableHead>
									<TableHead>As of</TableHead>
									<TableHead>Horizon</TableHead>
									<TableHead className="text-right">Up probability</TableHead>
									<TableHead>Call</TableHead>
									<TableHead className="text-right">Realised</TableHead>
									<TableHead>Outcome</TableHead>
									<TableHead className="w-10" />
								</TableRow>
							</TableHeader>
							<TableBody>
								{reviews.data.map((review) => (
									<ReviewRow
										key={review.id}
										review={review}
										onRemove={() => remove.mutate(review.id)}
									/>
								))}
							</TableBody>
						</Table>
					)}
				</CardContent>
			</Card>
		</div>
	)
}

function CalibrationCards({ summary }: { summary: CalibrationSummary }) {
	const skill =
		summary.brierScore === null
			? null
			: (summary.baselineBrier - summary.brierScore) / summary.baselineBrier

	return (
		<div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
			<Card>
				<CardHeader>
					<CardTitle>Track record</CardTitle>
					<CardDescription>
						{summary.resolved} settled · {summary.pending} still inside their horizon
					</CardDescription>
				</CardHeader>
				<CardContent className="grid grid-cols-2 gap-4">
					<Metric
						label="Directional accuracy"
						value={
							summary.directionalAccuracy === null
								? '-'
								: fmtProbability(summary.directionalAccuracy)
						}
						hint="Share of settled reviews where the side of 50% matched reality. Coin-flip is 50%."
					/>
					<Metric
						label="Brier score"
						value={summary.brierScore === null ? '-' : summary.brierScore.toFixed(3)}
						hint="Mean squared error of the probability. Lower is better; 0.25 is what an always-50% forecaster scores."
					/>
					<Metric
						label="Skill vs coin flip"
						value={skill === null ? '-' : `${skill > 0 ? '+' : ''}${(skill * 100).toFixed(0)}%`}
						hint="How much the Brier score beats the 0.25 baseline. Negative means worse than guessing."
						tone={skill === null ? undefined : skill > 0 ? 'bull' : 'bear'}
					/>
					<Metric
						label="Reviews saved"
						value={String(summary.totalReviews)}
						hint="Reviews built on real prices. Simulated ones are never saved."
					/>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Calibration</CardTitle>
					<CardDescription>
						Predicted probability against what actually happened, by bucket. A well-calibrated
						forecaster sits on the dashed line.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{summary.resolved === 0 ? (
						<p className="text-muted-foreground py-10 text-center text-sm">
							Nothing settled yet. Run some reviews and come back after their horizons elapse.
						</p>
					) : (
						<>
							<ul className="text-muted-foreground mb-2 flex flex-wrap gap-4 text-xs">
								<li className="flex items-center gap-1.5">
									<span aria-hidden className="bg-chart-1 h-2 w-3 rounded-sm" /> Predicted
								</li>
								<li className="flex items-center gap-1.5">
									<span aria-hidden className="bg-chart-5 h-2 w-3 rounded-sm" /> Actual
								</li>
							</ul>
							<div className="h-56">
								<ResponsiveContainer width="100%" height="100%">
									<BarChart
										data={summary.buckets.map((b) => ({
											label: b.label,
											predicted: b.predicted * 100,
											actual: b.actual === null ? null : b.actual * 100,
											count: b.count,
										}))}
										margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
										barGap={2}
									>
										<CartesianGrid
											stroke="var(--color-border)"
											strokeDasharray="2 4"
											vertical={false}
										/>
										<XAxis
											dataKey="label"
											stroke="var(--color-muted-foreground)"
											fontSize={11}
											tickLine={false}
											axisLine={false}
										/>
										<YAxis
											stroke="var(--color-muted-foreground)"
											fontSize={11}
											tickLine={false}
											axisLine={false}
											width={40}
											domain={[0, 100]}
											tickFormatter={(v: number) => `${v}%`}
										/>
										<ReferenceLine y={50} stroke="var(--color-border)" strokeDasharray="4 4" />
										<RTooltip
											cursor={{ fill: 'var(--color-muted)' }}
											contentStyle={{
												background: 'var(--color-popover)',
												border: '1px solid var(--color-border)',
												borderRadius: 8,
												fontSize: 12,
											}}
											formatter={(value, name) => [
												value === null || value === undefined
													? 'n/a'
													: `${Number(value).toFixed(0)}%`,
												String(name ?? ''),
											]}
										/>
										<Bar
											dataKey="predicted"
											name="Predicted"
											fill="var(--color-chart-1)"
											radius={[3, 3, 0, 0]}
										/>
										<Bar
											dataKey="actual"
											name="Actual"
											fill="var(--color-chart-5)"
											radius={[3, 3, 0, 0]}
										/>
									</BarChart>
								</ResponsiveContainer>
							</div>
							<p className="text-muted-foreground mt-2 text-xs">
								Buckets with few samples are noisy - treat anything under about 20 settled reviews
								per bucket as indicative only.
							</p>
						</>
					)}
				</CardContent>
			</Card>
		</div>
	)
}

function Metric({
	label,
	value,
	hint,
	tone,
}: {
	label: string
	value: string
	hint: string
	tone?: 'bull' | 'bear'
}) {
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
			<p
				className={cn(
					'tnum mt-0.5 text-2xl font-semibold',
					tone === 'bull' && 'text-bull',
					tone === 'bear' && 'text-bear'
				)}
			>
				{value}
			</p>
		</div>
	)
}

function ReviewRow({ review, onRemove }: { review: StockReview; onRemove: () => void }) {
	const outcome = review.outcome
	return (
		<TableRow>
			<TableCell>
				<Link
					to="/symbol/$symbol"
					params={{ symbol: review.symbol }}
					className="hover:text-chart-1 font-medium"
				>
					{review.symbol}
				</Link>
			</TableCell>
			<TableCell className="tnum text-xs">{review.asOf}</TableCell>
			<TableCell className="text-xs">{review.horizonDays}d</TableCell>
			<TableCell className="tnum text-right">
				{fmtProbability(review.forecast.upProbability)}
			</TableCell>
			<TableCell className={cn('text-xs', directionClass(review.forecast.signalScore))}>
				{SIGNAL_SHORT[review.forecast.signal]}
			</TableCell>
			<TableCell
				className={cn('tnum text-right', outcome ? directionClass(outcome.realizedChangePct) : '')}
			>
				{outcome ? fmtPct(outcome.realizedChangePct) : '-'}
			</TableCell>
			<TableCell>
				{outcome ? (
					<Badge
						variant={outcome.directionCorrect ? 'success' : 'destructive'}
						className="text-[10px]"
					>
						{outcome.directionCorrect ? 'Correct' : 'Wrong'} · Brier {outcome.brier.toFixed(2)}
					</Badge>
				) : (
					<Badge variant="outline" className="text-[10px]">
						Pending
					</Badge>
				)}
			</TableCell>
			<TableCell>
				<Button
					variant="ghost"
					size="icon"
					onClick={onRemove}
					aria-label={`Delete the ${review.symbol} review from ${review.asOf}`}
					className="text-muted-foreground hover:text-destructive size-8"
				>
					<Trash2 className="size-4" aria-hidden />
				</Button>
			</TableCell>
		</TableRow>
	)
}

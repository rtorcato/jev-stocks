import { useMutation, useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Play, RefreshCw, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { ChartPanel } from '#/components/chart-panel'
import { CHART_RANGES, type ChartRange } from '#/components/price-chart'
import { ReviewPanel } from '#/components/review-panel'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '#/components/ui/select'
import { Skeleton } from '#/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '#/components/ui/tabs'
import { getSymbolAnalysis, runStockReview } from '#/fn/market'
import { usePersistedState } from '#/hooks/use-persisted-state'
import { loadReviews } from '#/fn/reviews'
import {
	directionClass,
	fmtCompact,
	fmtDate,
	fmtNumber,
	fmtPct,
	fmtPrice,
	fmtProbability,
} from '#/lib/format'
import { type FeatureSnapshot, HORIZON_LABELS, HORIZONS, type Horizon } from '#/lib/types'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/symbol/$symbol')({
	component: SymbolPage,
	loader: async ({ params }) => getSymbolAnalysis({ data: { symbol: params.symbol, horizon: 5 } }),
})

function SymbolPage() {
	const initial = Route.useLoaderData()
	const { symbol } = Route.useParams()
	const [horizon, setHorizon] = usePersistedState<Horizon>(
		'jevstocks.horizon',
		5,
		(v: unknown): v is Horizon => (HORIZONS as readonly unknown[]).includes(v)
	)
	const [range, setRange] = usePersistedState<ChartRange>(
		'jevstocks.chartRange',
		'1Y',
		(v: unknown): v is ChartRange => CHART_RANGES.includes(v as ChartRange)
	)

	const analysis = useQuery({
		queryKey: ['analysis', symbol, horizon],
		queryFn: () => getSymbolAnalysis({ data: { symbol, horizon } }),
		initialData: horizon === 5 ? initial : undefined,
		staleTime: 60_000,
	})

	const history = useQuery({
		queryKey: ['reviews', symbol],
		queryFn: () => loadReviews({ data: { symbol } }),
		staleTime: 30_000,
	})

	const review = useMutation({
		mutationFn: () => runStockReview({ data: { symbol, horizon } }),
		onSuccess: (result) => {
			toast.success(
				result.review.engine === 'jev'
					? `Jev review complete in ${(result.review.latencyMs / 1000).toFixed(1)}s`
					: 'Local review complete (no Jev key configured)'
			)
			history.refetch()
		},
		onError: (error: Error) => toast.error(error.message),
	})

	const data = analysis.data
	const latestReview = review.data?.review ?? history.data?.[0] ?? null

	if (!data) {
		return (
			<div className="space-y-4">
				<Skeleton className="h-10 w-48" />
				<Skeleton className="h-80 w-full" />
			</div>
		)
	}

	const { quote, features, indicators } = data

	return (
		<div className="space-y-6">
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<div className="flex flex-wrap items-center gap-2">
						<h1 className="text-2xl font-semibold tracking-tight">{quote.symbol}</h1>
						{quote.exchange ? <Badge variant="outline">{quote.exchange}</Badge> : null}
						{quote.marketState ? (
							<Badge variant="secondary" className="text-[10px]">
								{quote.marketState}
							</Badge>
						) : null}
					</div>
					<p className="text-muted-foreground mt-0.5 text-sm">{quote.name}</p>
					<div className="mt-2 flex items-baseline gap-3">
						<span className="tnum text-3xl font-semibold">
							{fmtPrice(quote.price, quote.currency)}
						</span>
						<span className={cn('tnum text-sm font-medium', directionClass(quote.changePercent))}>
							{quote.change >= 0 ? '+' : ''}
							{fmtNumber(quote.change)} ({fmtPct(quote.changePercent)})
						</span>
					</div>
					<p className="text-muted-foreground mt-1 text-xs">
						Close of {fmtDate(features.asOf)} · {data.provider}
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<Select
						value={String(horizon)}
						onValueChange={(v: string) => setHorizon(Number(v) as Horizon)}
					>
						<SelectTrigger className="w-52" aria-label="Forecast horizon">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{HORIZONS.map((h) => (
								<SelectItem key={h} value={String(h)}>
									{HORIZON_LABELS[h]}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button onClick={() => review.mutate()} disabled={review.isPending}>
						{review.isPending ? (
							<RefreshCw className="size-4 animate-spin" aria-hidden />
						) : (
							<Play className="size-4" aria-hidden />
						)}
						{review.isPending ? 'Reviewing…' : 'Run review'}
					</Button>
				</div>
			</header>

			{data.degradedReason ? (
				<Alert variant="warning">
					<TriangleAlert aria-hidden />
					<AlertTitle>Simulated prices</AlertTitle>
					<AlertDescription>
						{data.degradedReason} The chart and every figure below are generated, not market data.
					</AlertDescription>
				</Alert>
			) : null}

			<Tabs defaultValue="chart">
				<TabsList>
					<TabsTrigger value="chart">Chart</TabsTrigger>
					<TabsTrigger value="review">
						Review
						{latestReview ? (
							<Badge variant="secondary" className="ml-1.5 text-[10px]">
								1
							</Badge>
						) : null}
					</TabsTrigger>
					<TabsTrigger value="indicators">Indicators</TabsTrigger>
				</TabsList>

				<TabsContent value="chart" className="mt-4">
					<ChartPanel series={indicators} range={range} onRangeChange={setRange} />
				</TabsContent>

				<TabsContent value="review" className="mt-4">
					{review.isPending ? (
						<ReviewSkeleton />
					) : latestReview ? (
						<ReviewPanel review={latestReview} currency={quote.currency} />
					) : (
						<Card>
							<CardHeader>
								<CardTitle>No review yet</CardTitle>
								<CardDescription>
									A review runs triage, then one focused Jev call per informative dimension, then a
									verdict. It is saved so its outcome can be scored once the horizon elapses.
								</CardDescription>
							</CardHeader>
							<CardContent>
								<Button onClick={() => review.mutate()}>
									<Play className="size-4" aria-hidden />
									Run review for {HORIZON_LABELS[horizon].toLowerCase()}
								</Button>
							</CardContent>
						</Card>
					)}
				</TabsContent>

				<TabsContent value="indicators" className="mt-4">
					<IndicatorGrid features={features} currency={quote.currency} />
				</TabsContent>
			</Tabs>
		</div>
	)
}

function ReviewSkeleton() {
	return (
		<div className="space-y-4">
			<Skeleton className="h-48 w-full" />
			<Skeleton className="h-32 w-full" />
			<Skeleton className="h-32 w-full" />
		</div>
	)
}

function IndicatorGrid({ features: f, currency }: { features: FeatureSnapshot; currency: string }) {
	const groups: Array<{ title: string; rows: Array<[string, string]> }> = [
		{
			title: 'Price',
			rows: [
				['Last close', fmtPrice(f.price.last, currency)],
				['1 day', fmtPct(f.price.changePct1d)],
				['5 days', fmtPct(f.price.changePct5d)],
				['20 days', fmtPct(f.price.changePct20d)],
				['60 days', fmtPct(f.price.changePct60d)],
				['120 days', fmtPct(f.price.changePct120d)],
			],
		},
		{
			title: 'Trend',
			rows: [
				['20-day average', fmtNumber(f.trend.sma20)],
				['50-day average', fmtNumber(f.trend.sma50)],
				['200-day average', f.trend.sma200 === null ? 'n/a' : fmtNumber(f.trend.sma200)],
				['Price vs 20-day', fmtPct(f.trend.priceVsSma20Pct)],
				[
					'Price vs 200-day',
					f.trend.priceVsSma200Pct === null ? 'n/a' : fmtPct(f.trend.priceVsSma200Pct),
				],
				['ADX (14)', fmtNumber(f.trend.adx14, 1)],
			],
		},
		{
			title: 'Momentum',
			rows: [
				['RSI (14)', fmtNumber(f.momentum.rsi14, 1)],
				['MACD', fmtNumber(f.momentum.macd, 4)],
				['MACD signal', fmtNumber(f.momentum.macdSignal, 4)],
				['Histogram', fmtNumber(f.momentum.macdHistogram, 4)],
				['Stochastic %K', fmtNumber(f.momentum.stochasticK14, 1)],
				['10-day rate of change', fmtPct(f.momentum.roc10Pct)],
			],
		},
		{
			title: 'Volatility',
			rows: [
				['ATR (14)', `${fmtNumber(f.volatility.atr14Pct)}%`],
				['Bollinger %B', fmtNumber(f.volatility.bollingerPercentB, 3)],
				['Band width', `${fmtNumber(f.volatility.bollingerBandwidthPct)}%`],
				['Realised vol (20d)', `${fmtNumber(f.volatility.realizedVol20AnnualizedPct, 1)}%`],
				['20d vs 60d vol', `${fmtNumber(f.volatility.volRatio20vs60, 2)}x`],
				['60-day drawdown', fmtPct(f.drawdown.fromPeak60dPct)],
			],
		},
		{
			title: 'Range',
			rows: [
				['52-week high', fmtNumber(f.range.high52w)],
				['52-week low', fmtNumber(f.range.low52w)],
				['Position in range', fmtProbability(f.range.percentileIn52wRange)],
				['From high', fmtPct(f.range.distanceFromHighPct)],
				['From low', fmtPct(f.range.distanceFromLowPct)],
			],
		},
		{
			title: 'Volume',
			rows: [
				['Latest', fmtCompact(f.volume.last)],
				['20-day average', fmtCompact(f.volume.average20)],
				['Ratio to average', `${fmtNumber(f.volume.ratioToAverage, 2)}x`],
				['On-balance volume', f.volume.onBalanceVolumeSlope20],
				['Up-day volume share', fmtProbability(f.volume.upDayVolumeShare20)],
			],
		},
	]

	return (
		<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{groups.map((group) => (
				<Card key={group.title} className="gap-3 py-4">
					<CardHeader className="px-4">
						<CardTitle className="text-sm">{group.title}</CardTitle>
					</CardHeader>
					<CardContent className="px-4">
						<dl className="space-y-1.5 text-sm">
							{group.rows.map(([label, value]) => (
								<div key={label} className="flex items-baseline justify-between gap-3">
									<dt className="text-muted-foreground text-xs">{label}</dt>
									<dd className="tnum font-medium">{value}</dd>
								</div>
							))}
						</dl>
					</CardContent>
				</Card>
			))}
		</div>
	)
}

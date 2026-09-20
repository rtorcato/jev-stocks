import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { Plus, RefreshCw, Trash2, TriangleAlert } from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'
import { Sparkline } from '#/components/analysis-primitives'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '#/components/ui/table'
import { getWatchlistOverview, type WatchlistRow } from '#/fn/market'
import { addSymbol, removeSymbol } from '#/fn/watchlist'
import { directionClass, fmtPct, fmtPrice, humanLabel, SIGNAL_SHORT } from '#/lib/format'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/')({
	component: WatchlistPage,
	loader: async () => getWatchlistOverview(),
})

function WatchlistPage() {
	const initial = Route.useLoaderData()
	const router = useRouter()
	const queryClient = useQueryClient()
	const [draft, setDraft] = React.useState('')

	const {
		data = initial,
		isFetching,
		refetch,
	} = useQuery({
		queryKey: ['watchlist-overview'],
		queryFn: () => getWatchlistOverview(),
		initialData: initial,
		staleTime: 60_000,
	})

	const add = useMutation({
		mutationFn: (symbol: string) => addSymbol({ data: { symbol } }),
		onSuccess: async (_, symbol) => {
			setDraft('')
			toast.success(`${symbol.toUpperCase()} added to the watchlist`)
			await queryClient.invalidateQueries({ queryKey: ['watchlist-overview'] })
			await router.invalidate()
		},
		onError: (error: Error) => toast.error(error.message),
	})

	const remove = useMutation({
		mutationFn: (symbol: string) => removeSymbol({ data: { symbol } }),
		onSuccess: async (_, symbol) => {
			toast.success(`${symbol} removed`)
			await queryClient.invalidateQueries({ queryKey: ['watchlist-overview'] })
			await router.invalidate()
		},
	})

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<h1 className="text-2xl font-semibold tracking-tight">Watchlist</h1>
					<p className="text-muted-foreground mt-1 text-sm">
						A fast local read on every symbol. Open one for the full staged Jev review.
					</p>
				</div>
				<Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
					<RefreshCw className={cn('size-4', isFetching && 'animate-spin')} aria-hidden />
					Refresh
				</Button>
			</div>

			{data.degradedReason ? (
				<Alert variant="warning">
					<TriangleAlert aria-hidden />
					<AlertTitle>Showing simulated prices</AlertTitle>
					<AlertDescription>
						{data.degradedReason} Every number below is generated, not market data.
					</AlertDescription>
				</Alert>
			) : null}

			<Card>
				<CardHeader>
					<CardTitle>Symbols</CardTitle>
					<CardDescription>
						{data.provider ? `Prices from ${data.provider}. ` : ''}
						The tilt column is the local heuristic - it costs nothing and runs on every row.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<form
						className="flex gap-2"
						onSubmit={(e) => {
							e.preventDefault()
							if (draft.trim()) add.mutate(draft.trim())
						}}
					>
						<Input
							value={draft}
							onChange={(e) => setDraft(e.target.value.toUpperCase())}
							placeholder="Add a ticker, e.g. TSLA"
							aria-label="Add a ticker to the watchlist"
							className="max-w-52"
						/>
						<Button type="submit" disabled={!draft.trim() || add.isPending}>
							<Plus className="size-4" aria-hidden />
							Add
						</Button>
					</form>

					{data.rows.length === 0 ? (
						<p className="text-muted-foreground py-8 text-center text-sm">
							Nothing on the watchlist yet. Add a ticker above.
						</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Symbol</TableHead>
									<TableHead className="text-right">Price</TableHead>
									<TableHead className="text-right">Change</TableHead>
									<TableHead>60 days</TableHead>
									<TableHead className="text-right">RSI</TableHead>
									<TableHead>Regime</TableHead>
									<TableHead className="text-right">Tilt</TableHead>
									<TableHead className="w-10" />
								</TableRow>
							</TableHeader>
							<TableBody>
								{data.rows.map((row) => (
									<Row key={row.symbol} row={row} onRemove={() => remove.mutate(row.symbol)} />
								))}
							</TableBody>
						</Table>
					)}
				</CardContent>
			</Card>
		</div>
	)
}

function Row({ row, onRemove }: { row: WatchlistRow; onRemove: () => void }) {
	if (row.error || !row.quote) {
		return (
			<TableRow>
				<TableCell className="font-medium">{row.symbol}</TableCell>
				<TableCell colSpan={6} className="text-muted-foreground text-xs whitespace-normal">
					{row.error ?? 'No data'}
				</TableCell>
				<TableCell>
					<RemoveButton symbol={row.symbol} onRemove={onRemove} />
				</TableCell>
			</TableRow>
		)
	}

	const { quote } = row
	return (
		<TableRow>
			<TableCell>
				<Link
					to="/symbol/$symbol"
					params={{ symbol: row.symbol }}
					className="hover:text-chart-1 block font-medium"
				>
					{row.symbol}
					<span className="text-muted-foreground block max-w-40 truncate text-xs font-normal">
						{quote.name}
					</span>
				</Link>
			</TableCell>
			<TableCell className="tnum text-right">{fmtPrice(quote.price, quote.currency)}</TableCell>
			<TableCell className={cn('tnum text-right', directionClass(quote.changePercent))}>
				{fmtPct(quote.changePercent)}
			</TableCell>
			<TableCell>
				<Sparkline values={row.sparkline} />
			</TableCell>
			<TableCell className="tnum text-right">{row.rsi14?.toFixed(0) ?? '-'}</TableCell>
			<TableCell className="text-muted-foreground text-xs">
				{row.trend ? humanLabel(row.trend) : '-'}
			</TableCell>
			<TableCell className={cn('tnum text-right', directionClass(row.signalScore ?? 0))}>
				{row.signal ? (
					<>
						{SIGNAL_SHORT[row.signal]}
						<span className="text-muted-foreground block text-[11px]">
							{(row.signalScore ?? 0) > 0 ? '+' : ''}
							{(row.signalScore ?? 0).toFixed(0)}
						</span>
					</>
				) : (
					'-'
				)}
			</TableCell>
			<TableCell>
				<RemoveButton symbol={row.symbol} onRemove={onRemove} />
			</TableCell>
		</TableRow>
	)
}

function RemoveButton({ symbol, onRemove }: { symbol: string; onRemove: () => void }) {
	return (
		<Button
			variant="ghost"
			size="icon"
			onClick={onRemove}
			aria-label={`Remove ${symbol} from the watchlist`}
			className="text-muted-foreground hover:text-destructive size-8"
		>
			<Trash2 className="size-4" aria-hidden />
		</Button>
	)
}

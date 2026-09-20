import * as React from 'react'
import {
	Area,
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	ComposedChart,
	Line,
	LineChart,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from 'recharts'
import { fmtCompact, fmtDate, fmtNumber, fmtShortDate } from '#/lib/format'
import type { IndicatorSeries } from '#/lib/types'
import { cn } from '#/lib/utils'

/**
 * Four stacked panels sharing one x-axis: price, volume, RSI, MACD.
 *
 * Deliberately NOT one chart with two y-axes. Price and volume live on
 * incomparable scales, and overlaying them on twin axes lets the author choose
 * where the lines appear to cross - the most common way a finance chart lies.
 * Separate panels keep every comparison honest.
 */

export const CHART_RANGES = ['3M', '6M', '1Y', '2Y', 'ALL'] as const
export type ChartRange = (typeof CHART_RANGES)[number]

const RANGE_BARS: Record<ChartRange, number> = {
	'3M': 63,
	'6M': 126,
	'1Y': 252,
	'2Y': 504,
	ALL: Number.MAX_SAFE_INTEGER,
}

interface Row {
	date: string
	close: number
	sma20: number | null
	sma50: number | null
	bandLower: number | null
	/** Recharts stacks areas, so the band is drawn as lower + height. */
	bandHeight: number | null
	volume: number
	up: boolean
	rsi: number | null
	macd: number | null
	signal: number | null
	histogram: number | null
}

function buildRows(series: IndicatorSeries, bars: number): Row[] {
	const start = Math.max(0, series.date.length - bars)
	const rows: Row[] = []
	for (let i = start; i < series.date.length; i++) {
		const date = series.date[i]
		const close = series.close[i]
		// Every series is built to the same length as `close`; a hole means the
		// caller handed us a malformed set, so the bar is dropped rather than
		// charted as a zero.
		if (date === undefined || close === undefined) continue
		const lower = series.bollingerLower[i] ?? null
		const upper = series.bollingerUpper[i] ?? null
		const previousClose = series.close[i - 1]
		rows.push({
			date,
			close,
			sma20: series.sma20[i] ?? null,
			sma50: series.sma50[i] ?? null,
			bandLower: lower,
			bandHeight: lower !== null && upper !== null ? upper - lower : null,
			volume: series.volume[i] ?? 0,
			up: previousClose === undefined ? true : close >= previousClose,
			rsi: series.rsi14[i] ?? null,
			macd: series.macd[i] ?? null,
			signal: series.macdSignal[i] ?? null,
			histogram: series.macdHistogram[i] ?? null,
		})
	}
	return rows
}

const AXIS = {
	stroke: 'var(--color-muted-foreground)',
	fontSize: 11,
	tickLine: false,
	axisLine: false,
} as const

const GRID = {
	stroke: 'var(--color-border)',
	strokeDasharray: '2 4',
	vertical: false,
} as const

function ChartTooltip({
	active,
	payload,
	label,
	formatter,
}: {
	active?: boolean
	payload?: Array<{
		name?: string
		value?: number | null
		color?: string
		dataKey?: string
	}>
	label?: string
	formatter?: (v: number) => string
}) {
	if (!active || !payload?.length) return null
	const fmt = formatter ?? ((v: number) => fmtNumber(v))
	return (
		<div className="bg-popover text-popover-foreground rounded-md border px-3 py-2 text-xs shadow-md">
			<div className="text-muted-foreground mb-1 font-medium">{label ? fmtDate(label) : ''}</div>
			<ul className="space-y-0.5">
				{payload
					.filter((p) => p.value !== null && p.value !== undefined && p.dataKey !== 'bandLower')
					.map((p) => (
						<li key={p.dataKey} className="flex items-center gap-2">
							<span aria-hidden className="size-2 rounded-full" style={{ background: p.color }} />
							<span className="text-muted-foreground">{p.name}</span>
							<span className="tnum ml-auto font-medium">{fmt(p.value as number)}</span>
						</li>
					))}
			</ul>
		</div>
	)
}

function Legend({ items }: { items: Array<{ label: string; color: string; dashed?: boolean }> }) {
	return (
		<ul className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
			{items.map((i) => (
				<li key={i.label} className="flex items-center gap-1.5">
					<span
						aria-hidden
						className="h-0.5 w-4 rounded-full"
						style={{
							background: i.dashed
								? `repeating-linear-gradient(90deg, ${i.color} 0 4px, transparent 4px 7px)`
								: i.color,
						}}
					/>
					{i.label}
				</li>
			))}
		</ul>
	)
}

function Panel({
	title,
	hint,
	legend,
	height,
	children,
}: {
	title: string
	hint?: string
	legend?: React.ReactNode
	height: number
	children: React.ReactElement
}) {
	return (
		<section className="space-y-1.5">
			<header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h3 className="text-sm font-medium">
					{title}
					{hint ? (
						<span className="text-muted-foreground ml-2 text-xs font-normal">{hint}</span>
					) : null}
				</h3>
				{legend}
			</header>
			<div style={{ height }}>
				<ResponsiveContainer width="100%" height="100%">
					{children}
				</ResponsiveContainer>
			</div>
		</section>
	)
}

export function PriceChart({
	series,
	range,
	className,
}: {
	series: IndicatorSeries
	range: ChartRange
	className?: string
}) {
	const rows = React.useMemo(() => buildRows(series, RANGE_BARS[range]), [series, range])
	if (rows.length === 0) return null

	const closes = rows.map((r) => r.close)
	const padding = (Math.max(...closes) - Math.min(...closes)) * 0.08 || 1
	const yDomain: [number, number] = [Math.min(...closes) - padding, Math.max(...closes) + padding]

	return (
		<div className={cn('space-y-6', className)}>
			<Panel
				title="Price"
				hint="daily close with moving averages"
				height={300}
				legend={
					<Legend
						items={[
							{ label: 'Close', color: 'var(--color-chart-1)' },
							{ label: '20-day average', color: 'var(--color-chart-3)' },
							{ label: '50-day average', color: 'var(--color-chart-5)' },
							{
								label: 'Bollinger band',
								color: 'var(--color-muted-foreground)',
								dashed: true,
							},
						]}
					/>
				}
			>
				<ComposedChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
					<CartesianGrid {...GRID} />
					<XAxis dataKey="date" {...AXIS} minTickGap={48} tickFormatter={fmtShortDate} />
					<YAxis
						{...AXIS}
						domain={yDomain}
						width={56}
						tickFormatter={(v: number) => fmtNumber(v, v >= 1000 ? 0 : 2)}
					/>
					<Tooltip
						content={<ChartTooltip />}
						cursor={{
							stroke: 'var(--color-muted-foreground)',
							strokeDasharray: '3 3',
						}}
					/>
					<Area
						dataKey="bandLower"
						name="Band low"
						stackId="band"
						stroke="none"
						fill="transparent"
						isAnimationActive={false}
					/>
					<Area
						dataKey="bandHeight"
						name="Bollinger band"
						stackId="band"
						stroke="none"
						fill="var(--color-muted-foreground)"
						fillOpacity={0.1}
						isAnimationActive={false}
					/>
					<Line
						dataKey="close"
						name="Close"
						stroke="var(--color-chart-1)"
						strokeWidth={2}
						dot={false}
						isAnimationActive={false}
					/>
					<Line
						dataKey="sma20"
						name="20-day average"
						stroke="var(--color-chart-3)"
						strokeWidth={1.5}
						dot={false}
						isAnimationActive={false}
					/>
					<Line
						dataKey="sma50"
						name="50-day average"
						stroke="var(--color-chart-5)"
						strokeWidth={1.5}
						dot={false}
						isAnimationActive={false}
					/>
				</ComposedChart>
			</Panel>

			<Panel title="Volume" hint="green bars are up days" height={110}>
				<BarChart data={rows} margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
					<CartesianGrid {...GRID} />
					<XAxis dataKey="date" {...AXIS} minTickGap={48} tickFormatter={fmtShortDate} hide />
					<YAxis {...AXIS} width={56} tickFormatter={fmtCompact} />
					<Tooltip
						content={<ChartTooltip formatter={fmtCompact} />}
						cursor={{ fill: 'var(--color-muted)' }}
					/>
					<Bar dataKey="volume" name="Volume" radius={[2, 2, 0, 0]} isAnimationActive={false}>
						{rows.map((r) => (
							<Cell
								key={r.date}
								fill={r.up ? 'var(--color-bull)' : 'var(--color-bear)'}
								fillOpacity={0.75}
							/>
						))}
					</Bar>
				</BarChart>
			</Panel>

			<Panel
				title="Relative Strength Index"
				hint="14-day; above 70 overbought, below 30 oversold"
				height={130}
			>
				<LineChart data={rows} margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
					<CartesianGrid {...GRID} />
					<XAxis dataKey="date" {...AXIS} minTickGap={48} tickFormatter={fmtShortDate} hide />
					<YAxis {...AXIS} width={56} domain={[0, 100]} ticks={[0, 30, 50, 70, 100]} />
					<ReferenceLine y={70} stroke="var(--color-border)" strokeDasharray="4 4" />
					<ReferenceLine y={30} stroke="var(--color-border)" strokeDasharray="4 4" />
					<Tooltip
						content={<ChartTooltip formatter={(v) => fmtNumber(v, 1)} />}
						cursor={{
							stroke: 'var(--color-muted-foreground)',
							strokeDasharray: '3 3',
						}}
					/>
					<Line
						dataKey="rsi"
						name="RSI (14)"
						stroke="var(--color-chart-1)"
						strokeWidth={1.75}
						dot={false}
						isAnimationActive={false}
					/>
				</LineChart>
			</Panel>

			<Panel
				title="MACD"
				hint="12/26/9"
				height={140}
				legend={
					<Legend
						items={[
							{ label: 'MACD', color: 'var(--color-chart-1)' },
							{ label: 'Signal', color: 'var(--color-chart-3)' },
						]}
					/>
				}
			>
				<ComposedChart data={rows} margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
					<CartesianGrid {...GRID} />
					<XAxis dataKey="date" {...AXIS} minTickGap={48} tickFormatter={fmtShortDate} />
					<YAxis {...AXIS} width={56} tickFormatter={(v: number) => fmtNumber(v, 1)} />
					<ReferenceLine y={0} stroke="var(--color-border)" />
					<Tooltip
						content={<ChartTooltip formatter={(v) => fmtNumber(v, 3)} />}
						cursor={{
							stroke: 'var(--color-muted-foreground)',
							strokeDasharray: '3 3',
						}}
					/>
					<Bar dataKey="histogram" name="Histogram" isAnimationActive={false} radius={[1, 1, 0, 0]}>
						{rows.map((r) => (
							<Cell
								key={r.date}
								fill={(r.histogram ?? 0) >= 0 ? 'var(--color-bull)' : 'var(--color-bear)'}
								fillOpacity={0.55}
							/>
						))}
					</Bar>
					<Line
						dataKey="macd"
						name="MACD"
						stroke="var(--color-chart-1)"
						strokeWidth={1.75}
						dot={false}
						isAnimationActive={false}
					/>
					<Line
						dataKey="signal"
						name="Signal"
						stroke="var(--color-chart-3)"
						strokeWidth={1.5}
						dot={false}
						isAnimationActive={false}
					/>
				</ComposedChart>
			</Panel>
		</div>
	)
}

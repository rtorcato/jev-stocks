import {
	enterFullscreen,
	exitFullscreen,
	isFullscreen,
	onFullscreenChange,
} from '@rtorcato/browser-common/fullscreen'
import { Maximize2, Minimize2 } from 'lucide-react'
import * as React from 'react'
import { Button } from '#/components/ui/button'
import { Card, CardContent } from '#/components/ui/card'
import type { IndicatorSeries } from '#/lib/types'
import { cn } from '#/lib/utils'
import { CHART_RANGES, type ChartRange, PriceChart } from './price-chart'

/**
 * The chart with its range switcher and a fullscreen control.
 *
 * Fullscreen earns its place here: four stacked panels at 700px of vertical
 * space are cramped on a laptop, and reading a chart is exactly the task where
 * the surrounding chrome stops helping.
 */
export function ChartPanel({
	series,
	range,
	onRangeChange,
}: {
	series: IndicatorSeries
	range: ChartRange
	onRangeChange: (range: ChartRange) => void
}) {
	const containerRef = React.useRef<HTMLDivElement>(null)
	const [expanded, setExpanded] = React.useState(false)

	React.useEffect(() => onFullscreenChange(() => setExpanded(!!isFullscreen())), [])

	const toggle = () => {
		if (isFullscreen()) void exitFullscreen()
		else if (containerRef.current) void enterFullscreen(containerRef.current)
	}

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-end gap-1">
				{CHART_RANGES.map((r) => (
					<Button
						key={r}
						size="sm"
						variant={r === range ? 'secondary' : 'ghost'}
						onClick={() => onRangeChange(r)}
						aria-pressed={r === range}
					>
						{r}
					</Button>
				))}
				<Button
					size="sm"
					variant="ghost"
					onClick={toggle}
					aria-label={expanded ? 'Exit fullscreen' : 'View the chart fullscreen'}
				>
					{expanded ? (
						<Minimize2 className="size-4" aria-hidden />
					) : (
						<Maximize2 className="size-4" aria-hidden />
					)}
				</Button>
			</div>
			<div ref={containerRef} className={cn(expanded && 'bg-background overflow-y-auto p-6')}>
				<Card>
					<CardContent>
						<PriceChart series={series} range={range} />
					</CardContent>
				</Card>
			</div>
		</div>
	)
}

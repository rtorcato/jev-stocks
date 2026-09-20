import { Link } from '@tanstack/react-router'
import { CandlestickChart } from 'lucide-react'
import { SymbolSearch } from './symbol-search'
import { ThemeToggle } from './theme-toggle'

const NAV = [
	{ to: '/', label: 'Watchlist' },
	{ to: '/reviews', label: 'Reviews' },
	{ to: '/settings', label: 'Settings' },
] as const

export function AppHeader() {
	return (
		<header className="bg-background/85 sticky top-0 z-40 border-b backdrop-blur">
			<div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
				<Link to="/" className="flex shrink-0 items-center gap-2 font-semibold tracking-tight">
					<CandlestickChart className="text-chart-1 size-5" aria-hidden />
					JevStocks
				</Link>

				<nav className="order-3 flex items-center gap-1 text-sm sm:order-none">
					{NAV.map((item) => (
						<Link
							key={item.to}
							to={item.to}
							className="text-muted-foreground hover:bg-accent hover:text-foreground rounded-md px-2.5 py-1.5 transition-colors"
							activeProps={{
								className: 'bg-accent text-foreground rounded-md px-2.5 py-1.5',
							}}
							activeOptions={{ exact: item.to === '/' }}
						>
							{item.label}
						</Link>
					))}
				</nav>

				<div className="ml-auto flex items-center gap-2">
					<SymbolSearch />
					<ThemeToggle />
				</div>
			</div>
		</header>
	)
}

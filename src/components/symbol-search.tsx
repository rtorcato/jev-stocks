import { onShortcut } from '@rtorcato/browser-common/keyboard'
import { useClickOutside, useDebounce } from '@rtorcato/react-common'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import * as React from 'react'
import { Input } from '#/components/ui/input'
import { searchSymbols } from '#/fn/market'
import { cn } from '#/lib/utils'

export function SymbolSearch({ className }: { className?: string }) {
	const navigate = useNavigate()
	const [value, setValue] = React.useState('')
	const [open, setOpen] = React.useState(false)
	const debounced = useDebounce(value.trim(), 250)
	const inputRef = React.useRef<HTMLInputElement>(null)
	const containerRef = useClickOutside<HTMLDivElement>(() => setOpen(false))

	// "/" is the conventional focus-search key, but only when the user is not
	// already typing into something.
	React.useEffect(
		() =>
			onShortcut(['/'], (event) => {
				const target = event.target as HTMLElement | null
				const tag = target?.tagName
				if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return
				event.preventDefault()
				inputRef.current?.focus()
			}),
		[]
	)

	const { data = [], isFetching } = useQuery({
		queryKey: ['search', debounced],
		queryFn: () => searchSymbols({ data: { query: debounced } }),
		enabled: debounced.length >= 1,
		staleTime: 60_000,
	})

	function go(symbol: string) {
		setValue('')
		setOpen(false)
		navigate({ to: '/symbol/$symbol', params: { symbol: symbol.toUpperCase() } })
	}

	return (
		<div ref={containerRef} className={cn('relative w-44 sm:w-64', className)}>
			<Search
				className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
				aria-hidden
			/>
			<Input
				ref={inputRef}
				value={value}
				onChange={(e) => {
					setValue(e.target.value.toUpperCase())
					setOpen(true)
				}}
				onFocus={() => setOpen(true)}
				onKeyDown={(e) => {
					if (e.key === 'Enter' && value.trim()) go(data[0]?.symbol ?? value.trim())
					if (e.key === 'Escape') {
						setOpen(false)
						e.currentTarget.blur()
					}
				}}
				placeholder="Search ticker…"
				aria-label="Search for a ticker (press / to focus)"
				className="pl-8"
			/>
			{open && debounced.length >= 1 ? (
				<div className="bg-popover absolute top-full right-0 z-50 mt-1 w-72 overflow-hidden rounded-md border shadow-md">
					{isFetching && data.length === 0 ? (
						<p className="text-muted-foreground p-3 text-xs">Searching…</p>
					) : data.length === 0 ? (
						<p className="text-muted-foreground p-3 text-xs">
							No matches. Press Enter to open “{debounced}” anyway.
						</p>
					) : (
						<ul className="max-h-72 overflow-y-auto py-1">
							{data.map((hit) => (
								<li key={`${hit.symbol}-${hit.exchange}`}>
									<button
										type="button"
										onClick={() => go(hit.symbol)}
										className="hover:bg-accent flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm"
									>
										<span className="font-medium">{hit.symbol}</span>
										<span className="text-muted-foreground truncate text-xs">{hit.name}</span>
										<span className="text-muted-foreground ml-auto shrink-0 text-[11px]">
											{hit.exchange}
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</div>
			) : null}
		</div>
	)
}

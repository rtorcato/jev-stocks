import { useTheme } from '@rtorcato/react-common'
import { Monitor, Moon, Sun } from 'lucide-react'
import * as React from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { cn } from '#/lib/utils'

const OPTIONS = [
	{ value: 'light', label: 'Light', icon: Sun },
	{ value: 'system', label: 'Match system', icon: Monitor },
	{ value: 'dark', label: 'Dark', icon: Moon },
] as const

/**
 * A three-way segmented control rather than a cycling button: with light, dark
 * and system to choose between, one toggle makes the current state ambiguous
 * and the next state unguessable.
 *
 * Built on real radio inputs, so arrow keys move between the options and the
 * group takes a single tab stop - behaviour that styled buttons would have to
 * reimplement. The inputs are visually hidden; the labels carry the styling.
 *
 * Theme state comes from @rtorcato/react-common, which handles the no-flash
 * script and the system-preference listener.
 */
export function ThemeToggle() {
	const { theme, setTheme } = useTheme()
	// The server cannot know the stored preference, so the first client render
	// has to match it. The real value lands immediately after hydration.
	const [mounted, setMounted] = React.useState(false)
	React.useEffect(() => setMounted(true), [])
	const active = mounted ? (theme ?? 'system') : 'system'

	return (
		<fieldset className="bg-muted inline-flex items-center gap-0.5 rounded-lg border-0 p-0.5">
			<legend className="sr-only">Colour theme</legend>
			{OPTIONS.map((option) => {
				const Icon = option.icon
				const isActive = active === option.value
				return (
					<Tooltip key={option.value}>
						<TooltipTrigger asChild>
							<label
								className={cn(
									'inline-flex size-7 cursor-pointer items-center justify-center rounded-md transition-colors',
									'has-[:focus-visible]:ring-ring/50 has-[:focus-visible]:ring-[3px]',
									isActive
										? 'bg-background text-foreground shadow-sm'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								<input
									type="radio"
									name="theme"
									value={option.value}
									checked={isActive}
									onChange={() => setTheme(option.value)}
									className="sr-only"
								/>
								<Icon className="size-3.5" aria-hidden />
								<span className="sr-only">{option.label}</span>
							</label>
						</TooltipTrigger>
						<TooltipContent>{option.label}</TooltipContent>
					</Tooltip>
				)
			})}
		</fieldset>
	)
}

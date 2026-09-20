import { ThemeProvider } from '@rtorcato/react-common'
import { TanStackDevtools } from '@tanstack/react-devtools'
import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, HeadContent, Scripts } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { AppHeader } from '#/components/app-header'
import { Toaster } from '#/components/ui/sonner'
import { TooltipProvider } from '#/components/ui/tooltip'
import TanStackQueryDevtools from '#/integrations/tanstack-query/devtools'
import appCss from '#/styles.css?url'

interface RouterContext {
	queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
	head: () => ({
		meta: [
			{ charSet: 'utf-8' },
			{ name: 'viewport', content: 'width=device-width, initial-scale=1' },
			{ title: 'JevStocks - calibrated stock reviews' },
			{
				name: 'description',
				content:
					'Technical stock analysis with calibrated probabilities from TypeSafe AI’s Jev System One model.',
			},
		],
		links: [{ rel: 'stylesheet', href: appCss }],
	}),
	shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
	return (
		// next-themes (via @rtorcato/react-common) writes the resolved theme onto
		// <html> before paint, so the server markup never matches - hence the
		// suppression here, which is scoped to this one element.
		<html lang="en" suppressHydrationWarning>
			<head>
				<HeadContent />
			</head>
			<body className="min-h-screen">
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					enableSystem
					disableTransitionOnChange
				>
					<TooltipProvider>
						<AppHeader />
						<main className="mx-auto w-full max-w-6xl px-4 py-6">{children}</main>
						<Toaster />
					</TooltipProvider>
				</ThemeProvider>
				<TanStackDevtools
					config={{ position: 'bottom-right' }}
					plugins={[
						{
							name: 'Tanstack Router',
							render: <TanStackRouterDevtoolsPanel />,
						},
						TanStackQueryDevtools,
					]}
				/>
				<Scripts />
			</body>
		</html>
	)
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Check, KeyRound, Minus } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Badge } from '#/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Label } from '#/components/ui/label'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '#/components/ui/select'
import { Separator } from '#/components/ui/separator'
import { Switch } from '#/components/ui/switch'
import { loadSettings, saveSettings } from '#/fn/settings'
import {
	HORIZON_LABELS,
	HORIZONS,
	PROVIDER_IDS,
	PROVIDER_LABELS,
	type Horizon,
	type ProviderId,
} from '#/lib/types'

export const Route = createFileRoute('/settings')({
	component: SettingsPage,
	loader: async () => loadSettings(),
})

function SettingsPage() {
	const initial = Route.useLoaderData()
	const queryClient = useQueryClient()

	const { data = initial } = useQuery({
		queryKey: ['settings'],
		queryFn: () => loadSettings(),
		initialData: initial,
	})

	const save = useMutation({
		mutationFn: saveSettings,
		onSuccess: async () => {
			toast.success('Settings saved')
			await queryClient.invalidateQueries({ queryKey: ['settings'] })
			await queryClient.invalidateQueries({ queryKey: ['watchlist-overview'] })
		},
		onError: (error: Error) => toast.error(error.message),
	})

	const patch = (data: Parameters<typeof saveSettings>[0]['data']) => save.mutate({ data })

	return (
		<div className="max-w-3xl space-y-6">
			<div>
				<h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
				<p className="text-muted-foreground mt-1 text-sm">
					Preferences are saved to <code className="text-xs">.data/jevstocks.json</code>. API keys
					are not — they come from the environment, so nothing secret is ever written to disk or
					sent to the browser.
				</p>
			</div>

			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<KeyRound className="size-4" aria-hidden />
						Credentials
					</CardTitle>
					<CardDescription>
						Read-only here by design. Set these in <code className="text-xs">.env</code> (copy{' '}
						<code className="text-xs">.env.example</code> to start) and restart the server.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-3">
					<CredentialRow
						name="Jev (TypeSafe AI)"
						envName="TYPESAFE_API_KEY"
						present={data.hasTypesafeKey}
						unlocks="The staged review pipeline. Without it, reviews fall back to the local rule set and heuristic."
					/>
					<CredentialRow
						name="Alpha Vantage"
						envName="ALPHAVANTAGE_API_KEY"
						present={data.hasAlphaVantageKey}
						unlocks="Only needed if you select Alpha Vantage as the market data provider."
					/>
					<CredentialRow
						name="Finnhub"
						envName="FINNHUB_API_KEY"
						present={data.hasFinnhubKey}
						unlocks="Only needed if you select Finnhub as the market data provider."
					/>

					{!data.hasTypesafeKey ? (
						<Alert>
							<KeyRound aria-hidden />
							<AlertTitle>Running without Jev</AlertTitle>
							<AlertDescription>
								Charts, indicators and the deterministic rule set all work. The verdict is the local
								heuristic and is labelled as such.
							</AlertDescription>
						</Alert>
					) : null}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Analysis</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<ToggleRow
						id="jev-enabled"
						label="Use Jev for reviews"
						hint="Turn off to force the local heuristic without removing your key."
						checked={data.jevEnabled}
						disabled={!data.hasTypesafeKey}
						onChange={(v) => patch({ jevEnabled: v })}
					/>

					<Separator />

					<div className="space-y-2">
						<Label htmlFor="horizon">Default forecast horizon</Label>
						<Select
							value={String(data.defaultHorizon)}
							onValueChange={(v: string) => patch({ defaultHorizon: Number(v) as Horizon })}
						>
							<SelectTrigger id="horizon" className="w-full max-w-sm">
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
					</div>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Market data</CardTitle>
					<CardDescription>
						Yahoo Finance needs no key and is the default. The others are official APIs with free
						tiers and tighter rate limits.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="space-y-2">
						<Label htmlFor="provider">Provider</Label>
						<Select
							value={data.provider}
							onValueChange={(v: string) => patch({ provider: v as ProviderId })}
						>
							<SelectTrigger id="provider" className="w-full max-w-sm">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{PROVIDER_IDS.map((id) => (
									<SelectItem key={id} value={id}>
										{PROVIDER_LABELS[id]}
										{id === 'yahoo' ? ' — no key needed' : ' — needs an API key'}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<ProviderWarning settings={data} />
					</div>

					<Separator />

					<ToggleRow
						id="offline-demo"
						label="Offline demo data"
						hint="Deterministic simulated prices, for working without a network. Always labelled as simulated, and reviews built on it are never saved to your track record."
						checked={data.offlineDemo}
						onChange={(v) => patch({ offlineDemo: v })}
					/>
				</CardContent>
			</Card>
		</div>
	)
}

function CredentialRow({
	name,
	envName,
	present,
	unlocks,
}: {
	name: string
	envName: string
	present: boolean
	unlocks: string
}) {
	return (
		<div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
			<div className="min-w-0">
				<p className="text-sm font-medium">{name}</p>
				<code className="text-muted-foreground text-xs">{envName}</code>
				<p className="text-muted-foreground mt-1 text-xs">{unlocks}</p>
			</div>
			{present ? (
				<Badge variant="success" className="shrink-0 gap-1">
					<Check className="size-3" aria-hidden />
					Configured
				</Badge>
			) : (
				<Badge variant="outline" className="text-muted-foreground shrink-0 gap-1">
					<Minus className="size-3" aria-hidden />
					Not set
				</Badge>
			)}
		</div>
	)
}

function ProviderWarning({
	settings,
}: {
	settings: { provider: ProviderId; hasAlphaVantageKey: boolean; hasFinnhubKey: boolean }
}) {
	const missing =
		(settings.provider === 'alphavantage' && !settings.hasAlphaVantageKey) ||
		(settings.provider === 'finnhub' && !settings.hasFinnhubKey)
	if (!missing) return null
	return (
		<p className="text-bear text-xs">
			{PROVIDER_LABELS[settings.provider]} is selected but its key is not set, so price lookups will
			fall back to simulated data.
		</p>
	)
}

function ToggleRow({
	id,
	label,
	hint,
	checked,
	disabled,
	onChange,
}: {
	id: string
	label: string
	hint: string
	checked: boolean
	disabled?: boolean
	onChange: (value: boolean) => void
}) {
	return (
		<div className="flex items-center justify-between gap-4">
			<div>
				<Label htmlFor={id}>{label}</Label>
				<p className="text-muted-foreground mt-0.5 text-xs">{hint}</p>
			</div>
			<Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
		</div>
	)
}

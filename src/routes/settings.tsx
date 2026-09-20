import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Check, KeyRound, Save } from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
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
	type Horizon,
	PROVIDER_IDS,
	PROVIDER_LABELS,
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

	const [typesafeKey, setTypesafeKey] = React.useState('')
	const [alphaKey, setAlphaKey] = React.useState('')
	const [finnhubKey, setFinnhubKey] = React.useState('')

	const save = useMutation({
		mutationFn: saveSettings,
		onSuccess: async () => {
			setTypesafeKey('')
			setAlphaKey('')
			setFinnhubKey('')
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
					Keys are stored server-side in <code className="text-xs">.data/jevstocks.json</code> and
					never sent to the browser. Environment variables take over when a field is left blank.
				</p>
			</div>

			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<KeyRound className="size-4" aria-hidden />
						Jev (TypeSafe AI)
					</CardTitle>
					<CardDescription>
						Without a key the app still works - charts, indicators and the deterministic rule set
						all run locally, and the verdict falls back to a transparent heuristic.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="flex items-center justify-between gap-4">
						<div>
							<Label htmlFor="jev-enabled">Use Jev for reviews</Label>
							<p className="text-muted-foreground mt-0.5 text-xs">
								Turn off to force the local heuristic without deleting your key.
							</p>
						</div>
						<Switch
							id="jev-enabled"
							checked={data.jevEnabled}
							onCheckedChange={(v) => patch({ jevEnabled: v })}
						/>
					</div>

					<Separator />

					<div className="space-y-2">
						<Label htmlFor="typesafe-key">API key</Label>
						<div className="flex flex-wrap items-center gap-2">
							<Input
								id="typesafe-key"
								type="password"
								value={typesafeKey}
								onChange={(e) => setTypesafeKey(e.target.value)}
								placeholder={data.hasTypesafeKey ? '•••••••••• (saved)' : 'ts-…'}
								className="max-w-sm"
							/>
							<Button
								onClick={() => patch({ typesafeKey })}
								disabled={!typesafeKey || save.isPending}
							>
								<Save className="size-4" aria-hidden />
								Save key
							</Button>
							{data.hasTypesafeKey ? (
								<Button
									variant="ghost"
									onClick={() => patch({ typesafeKey: '__clear__' })}
									disabled={save.isPending}
								>
									Clear
								</Button>
							) : null}
						</div>
						<KeyStatus
							present={data.hasTypesafeKey}
							fromEnv={data.typesafeKeyFromEnv}
							envName="TYPESAFE_API_KEY"
						/>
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
							onValueChange={(v) => patch({ provider: v as ProviderId })}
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
					</div>

					<Separator />

					<ProviderKey
						id="alpha-key"
						label="Alpha Vantage key"
						value={alphaKey}
						onChange={setAlphaKey}
						present={data.hasAlphaVantageKey}
						envName="ALPHAVANTAGE_API_KEY"
						onSave={() => patch({ alphaVantageKey: alphaKey })}
						onClear={() => patch({ alphaVantageKey: '__clear__' })}
						pending={save.isPending}
					/>

					<ProviderKey
						id="finnhub-key"
						label="Finnhub key"
						value={finnhubKey}
						onChange={setFinnhubKey}
						present={data.hasFinnhubKey}
						envName="FINNHUB_API_KEY"
						onSave={() => patch({ finnhubKey })}
						onClear={() => patch({ finnhubKey: '__clear__' })}
						pending={save.isPending}
					/>

					<Separator />

					<div className="flex items-center justify-between gap-4">
						<div>
							<Label htmlFor="offline-demo">Offline demo data</Label>
							<p className="text-muted-foreground mt-0.5 text-xs">
								Deterministic simulated prices, for working without a network. Always labelled as
								simulated, and reviews built on it are never saved to your track record.
							</p>
						</div>
						<Switch
							id="offline-demo"
							checked={data.offlineDemo}
							onCheckedChange={(v) => patch({ offlineDemo: v })}
						/>
					</div>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Defaults</CardTitle>
				</CardHeader>
				<CardContent>
					<div className="space-y-2">
						<Label htmlFor="horizon">Default forecast horizon</Label>
						<Select
							value={String(data.defaultHorizon)}
							onValueChange={(v) => patch({ defaultHorizon: Number(v) as Horizon })}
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
		</div>
	)
}

function KeyStatus({
	present,
	fromEnv,
	envName,
}: {
	present: boolean
	fromEnv?: boolean
	envName: string
}) {
	if (!present) {
		return (
			<p className="text-muted-foreground text-xs">
				Not set. You can also export <code className="text-xs">{envName}</code> before starting the
				server.
			</p>
		)
	}
	return (
		<p className="text-muted-foreground flex items-center gap-1.5 text-xs">
			<Check className="text-bull size-3.5" aria-hidden />
			Key configured
			{fromEnv ? (
				<Badge variant="outline" className="text-[10px]">
					from {envName}
				</Badge>
			) : null}
		</p>
	)
}

function ProviderKey({
	id,
	label,
	value,
	onChange,
	present,
	envName,
	onSave,
	onClear,
	pending,
}: {
	id: string
	label: string
	value: string
	onChange: (v: string) => void
	present: boolean
	envName: string
	onSave: () => void
	onClear: () => void
	pending: boolean
}) {
	return (
		<div className="space-y-2">
			<Label htmlFor={id}>{label}</Label>
			<div className="flex flex-wrap items-center gap-2">
				<Input
					id={id}
					type="password"
					value={value}
					onChange={(e) => onChange(e.target.value)}
					placeholder={present ? '•••••••••• (saved)' : 'Paste a key'}
					className="max-w-sm"
				/>
				<Button variant="outline" onClick={onSave} disabled={!value || pending}>
					Save
				</Button>
				{present ? (
					<Button variant="ghost" onClick={onClear} disabled={pending}>
						Clear
					</Button>
				) : null}
			</div>
			<KeyStatus present={present} envName={envName} />
		</div>
	)
}

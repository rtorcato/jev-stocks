/**
 * Server-side store: user preferences and the watchlist, in one JSON file.
 *
 * Deliberately file-based rather than a database - this is a single-user
 * desktop-style app, and a file keeps it dependency-free and easy to inspect.
 *
 * Secrets are NOT here. API keys come from the environment only, are never
 * written to disk, and never cross the wire: the browser is told whether a key
 * is present, never what it is. That keeps `.data/` free of anything sensitive
 * and leaves exactly one place to look for a credential.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { getENV } from '@rtorcato/js-common/env'
import { safeJsonParse } from '@rtorcato/js-common/json'
import type {
	AppSettings,
	Horizon,
	ProviderId,
	PublicSettings,
	StoredPreferences,
} from '#/lib/types'
import { HORIZONS, PROVIDER_IDS } from '#/lib/types'

const DATA_FILE = join(process.cwd(), '.data', 'jevstocks.json')

interface StoredState {
	settings: Partial<StoredPreferences>
	watchlist: string[]
}

const DEFAULT_WATCHLIST = ['AAPL', 'MSFT', 'NVDA', 'SPY']

const DEFAULTS: StoredPreferences = {
	provider: 'yahoo',
	defaultHorizon: 5,
	jevEnabled: true,
	offlineDemo: false,
}

/** Keys that older builds persisted into the JSON file. */
const LEGACY_SECRET_KEYS = ['typesafeKey', 'alphaVantageKey', 'finnhubKey'] as const

let cache: StoredState | null = null

async function read(): Promise<StoredState> {
	if (cache) return cache
	const raw = await readFile(DATA_FILE, 'utf8').catch(() => null)
	const parsed = raw ? safeJsonParse<Partial<StoredState>>(raw) : null
	const settings: Record<string, unknown> = { ...(parsed?.settings ?? {}) }

	// A file written before secrets moved to the environment may still hold
	// them. Drop them on read so they can never be served or re-saved, and say
	// so loudly enough that the user knows to rotate and re-add them to .env.
	const stranded = LEGACY_SECRET_KEYS.filter((k) => settings[k])
	if (stranded.length > 0) {
		for (const key of LEGACY_SECRET_KEYS) delete settings[key]
		console.warn(
			`[jevstocks] Removed ${stranded.join(', ')} from .data/jevstocks.json - API keys now come from .env only. Move them there and rotate them, since they were previously written to disk.`
		)
	}

	cache = {
		settings: settings as Partial<StoredPreferences>,
		watchlist: Array.isArray(parsed?.watchlist) ? parsed.watchlist : [...DEFAULT_WATCHLIST],
	}
	if (stranded.length > 0) await write(cache)
	return cache
}

async function write(state: StoredState): Promise<void> {
	cache = state
	await mkdir(dirname(DATA_FILE), { recursive: true })
	await writeFile(DATA_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}

const isProvider = (v: unknown): v is ProviderId =>
	typeof v === 'string' && (PROVIDER_IDS as readonly string[]).includes(v)

const isHorizon = (v: unknown): v is Horizon =>
	typeof v === 'number' && (HORIZONS as readonly number[]).includes(v)

const envFlag = (name: string, fallback: boolean): boolean => {
	const raw = getENV(name, '').trim().toLowerCase()
	if (raw === '') return fallback
	return raw === '1' || raw === 'true' || raw === 'yes'
}

/** The stored preferences, with environment variables supplying the defaults. */
async function getPreferences(): Promise<StoredPreferences> {
	const { settings } = await read()
	const envProvider = getENV('MARKET_PROVIDER', '')
	const envHorizon = Number(getENV('DEFAULT_HORIZON', ''))

	return {
		provider: isProvider(settings.provider)
			? settings.provider
			: isProvider(envProvider)
				? envProvider
				: DEFAULTS.provider,
		defaultHorizon: isHorizon(settings.defaultHorizon)
			? settings.defaultHorizon
			: isHorizon(envHorizon)
				? envHorizon
				: DEFAULTS.defaultHorizon,
		jevEnabled: settings.jevEnabled ?? envFlag('JEV_ENABLED', DEFAULTS.jevEnabled),
		offlineDemo: settings.offlineDemo ?? envFlag('OFFLINE_DEMO', DEFAULTS.offlineDemo),
	}
}

/** Everything the server needs, including the secrets from the environment. */
export async function getSettings(): Promise<AppSettings> {
	return {
		...(await getPreferences()),
		alphaVantageKey: getENV('ALPHAVANTAGE_API_KEY', ''),
		finnhubKey: getENV('FINNHUB_API_KEY', ''),
		typesafeKey: getENV('TYPESAFE_API_KEY', ''),
	}
}

/** The browser-safe projection: preferences plus presence flags, never secrets. */
export async function getPublicSettings(): Promise<PublicSettings> {
	const settings = await getSettings()
	return {
		provider: settings.provider,
		defaultHorizon: settings.defaultHorizon,
		jevEnabled: settings.jevEnabled,
		offlineDemo: settings.offlineDemo,
		hasAlphaVantageKey: settings.alphaVantageKey.length > 0,
		hasFinnhubKey: settings.finnhubKey.length > 0,
		hasTypesafeKey: settings.typesafeKey.length > 0,
	}
}

/** Only non-secret preferences are writable; there is no path to store a key. */
export type SettingsPatch = Partial<StoredPreferences>

export async function updateSettings(patch: SettingsPatch): Promise<PublicSettings> {
	const state = await read()
	const settings = { ...state.settings }
	if (isProvider(patch.provider)) settings.provider = patch.provider
	if (isHorizon(patch.defaultHorizon)) settings.defaultHorizon = patch.defaultHorizon
	if (typeof patch.jevEnabled === 'boolean') settings.jevEnabled = patch.jevEnabled
	if (typeof patch.offlineDemo === 'boolean') settings.offlineDemo = patch.offlineDemo
	await write({ ...state, settings })
	return getPublicSettings()
}

// --- watchlist -------------------------------------------------------------

export async function getWatchlist(): Promise<string[]> {
	return [...(await read()).watchlist]
}

export async function addToWatchlist(symbol: string): Promise<string[]> {
	const ticker = symbol.trim().toUpperCase()
	if (!ticker) return getWatchlist()
	const state = await read()
	if (!state.watchlist.includes(ticker)) {
		await write({ ...state, watchlist: [...state.watchlist, ticker] })
	}
	return getWatchlist()
}

export async function removeFromWatchlist(symbol: string): Promise<string[]> {
	const ticker = symbol.trim().toUpperCase()
	const state = await read()
	await write({ ...state, watchlist: state.watchlist.filter((s) => s !== ticker) })
	return getWatchlist()
}

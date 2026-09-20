/**
 * Tiny server-side store: settings + watchlist in one JSON file.
 *
 * Deliberately file-based rather than a database - this is a single-user
 * desktop-style app, and a file keeps it dependency-free and easy to inspect.
 * API keys never leave the server: only presence flags are sent to the browser.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { getENV } from '@rtorcato/js-common/env'
import { safeJsonParse } from '@rtorcato/js-common/json'
import { dirname, join } from 'node:path'
import type { AppSettings, Horizon, ProviderId, PublicSettings } from '#/lib/types'
import { HORIZONS, PROVIDER_IDS } from '#/lib/types'

const DATA_FILE = join(process.cwd(), '.data', 'jevstocks.json')

interface StoredState {
	settings: Partial<AppSettings>
	watchlist: string[]
}

const DEFAULT_WATCHLIST = ['AAPL', 'MSFT', 'NVDA', 'SPY']

const DEFAULTS: AppSettings = {
	provider: 'yahoo',
	alphaVantageKey: '',
	finnhubKey: '',
	typesafeKey: '',
	defaultHorizon: 5,
	jevEnabled: true,
	offlineDemo: false,
}

let cache: StoredState | null = null

async function read(): Promise<StoredState> {
	if (cache) return cache
	const raw = await readFile(DATA_FILE, 'utf8').catch(() => null)
	const parsed = raw ? safeJsonParse<Partial<StoredState>>(raw) : null
	cache = {
		settings: parsed?.settings ?? {},
		watchlist: Array.isArray(parsed?.watchlist) ? parsed.watchlist : [...DEFAULT_WATCHLIST],
	}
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

/** Full settings, with environment variables filling any blanks. */
export async function getSettings(): Promise<AppSettings> {
	const { settings } = await read()
	const envProvider = getENV('MARKET_PROVIDER', '')
	return {
		provider: isProvider(settings.provider)
			? settings.provider
			: isProvider(envProvider)
				? envProvider
				: DEFAULTS.provider,
		alphaVantageKey: settings.alphaVantageKey || getENV('ALPHAVANTAGE_API_KEY', ''),
		finnhubKey: settings.finnhubKey || getENV('FINNHUB_API_KEY', ''),
		typesafeKey: settings.typesafeKey || getENV('TYPESAFE_API_KEY', ''),
		defaultHorizon: isHorizon(settings.defaultHorizon)
			? settings.defaultHorizon
			: DEFAULTS.defaultHorizon,
		jevEnabled: settings.jevEnabled ?? DEFAULTS.jevEnabled,
		offlineDemo: settings.offlineDemo ?? DEFAULTS.offlineDemo,
	}
}

/** The browser-safe projection: flags, never secrets. */
export async function getPublicSettings(): Promise<PublicSettings> {
	const s = await getSettings()
	const { settings } = await read()
	return {
		provider: s.provider,
		defaultHorizon: s.defaultHorizon,
		jevEnabled: s.jevEnabled,
		offlineDemo: s.offlineDemo,
		hasAlphaVantageKey: s.alphaVantageKey.length > 0,
		hasFinnhubKey: s.finnhubKey.length > 0,
		hasTypesafeKey: s.typesafeKey.length > 0,
		typesafeKeyFromEnv: !settings.typesafeKey && !!getENV('TYPESAFE_API_KEY', ''),
	}
}

export interface SettingsPatch {
	provider?: ProviderId
	defaultHorizon?: Horizon
	jevEnabled?: boolean
	offlineDemo?: boolean
	/** Empty string leaves the key untouched; the literal "__clear__" removes it. */
	alphaVantageKey?: string
	finnhubKey?: string
	typesafeKey?: string
}

const CLEAR = '__clear__'

function applyKey(current: string | undefined, next: string | undefined): string | undefined {
	if (next === undefined || next === '') return current
	if (next === CLEAR) return ''
	return next
}

export async function updateSettings(patch: SettingsPatch): Promise<PublicSettings> {
	const state = await read()
	const settings = { ...state.settings }
	if (isProvider(patch.provider)) settings.provider = patch.provider
	if (isHorizon(patch.defaultHorizon)) settings.defaultHorizon = patch.defaultHorizon
	if (typeof patch.jevEnabled === 'boolean') settings.jevEnabled = patch.jevEnabled
	if (typeof patch.offlineDemo === 'boolean') settings.offlineDemo = patch.offlineDemo
	settings.alphaVantageKey = applyKey(settings.alphaVantageKey, patch.alphaVantageKey)
	settings.finnhubKey = applyKey(settings.finnhubKey, patch.finnhubKey)
	settings.typesafeKey = applyKey(settings.typesafeKey, patch.typesafeKey)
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
	await write({
		...state,
		watchlist: state.watchlist.filter((s) => s !== ticker),
	})
	return getWatchlist()
}

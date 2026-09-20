import type { AppSettings } from '#/lib/types'
import { createAlphaVantageProvider } from './alphavantage'
import { demoProvider } from './demo'
import { createFinnhubProvider } from './finnhub'
import { MarketDataError, type MarketProvider } from './types'
import { yahooProvider } from './yahoo'

export { demoProvider } from './demo'
export type { MarketProvider } from './types'
export { MarketDataError } from './types'

/** Resolve the configured provider, or explain exactly what is missing. */
export function resolveProvider(settings: AppSettings): MarketProvider {
	switch (settings.provider) {
		case 'alphavantage':
			if (!settings.alphaVantageKey) {
				throw new MarketDataError(
					'Alpha Vantage is selected but no API key is set. Add one in Settings.',
					'alphavantage'
				)
			}
			return createAlphaVantageProvider(settings.alphaVantageKey)
		case 'finnhub':
			if (!settings.finnhubKey) {
				throw new MarketDataError(
					'Finnhub is selected but no API key is set. Add one in Settings.',
					'finnhub'
				)
			}
			return createFinnhubProvider(settings.finnhubKey)
		default:
			return yahooProvider
	}
}

export interface ProviderOutcome<T> {
	data: T
	provider: string
	/** Set when the live provider failed and demo data was used instead. */
	degradedReason: string | null
}

/**
 * Run a provider call, falling back to deterministic demo data if the live
 * source is unreachable. The caller always learns which one answered, so the
 * UI can say so plainly rather than quietly showing invented numbers.
 */
export async function withFallback<T>(
	settings: AppSettings,
	run: (provider: MarketProvider) => Promise<T>
): Promise<ProviderOutcome<T>> {
	if (settings.offlineDemo) {
		return {
			data: await run(demoProvider),
			provider: demoProvider.label,
			degradedReason: 'Offline demo data is switched on in Settings.',
		}
	}
	try {
		const provider = resolveProvider(settings)
		return {
			data: await run(provider),
			provider: provider.label,
			degradedReason: null,
		}
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error)
		return {
			data: await run(demoProvider),
			provider: demoProvider.label,
			degradedReason: reason,
		}
	}
}

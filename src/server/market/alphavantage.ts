/** Alpha Vantage provider - official, free tier, needs an API key. */

import type { QuoteSnapshot, SearchHit } from '#/lib/types'
import { MarketDataError, type MarketProvider, normalizeSymbol } from './types'

const BASE = 'https://www.alphavantage.co/query'

async function call(params: Record<string, string>, apiKey: string) {
	const url = new URL(BASE)
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
	url.searchParams.set('apikey', apiKey)

	const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
	if (!res.ok) {
		throw new MarketDataError(`Alpha Vantage responded ${res.status}.`, 'alphavantage')
	}
	const json = (await res.json()) as Record<string, unknown>
	// Alpha Vantage reports errors and throttling with a 200 and a message body.
	if (typeof json['Error Message'] === 'string') {
		throw new MarketDataError(String(json['Error Message']), 'alphavantage')
	}
	if (typeof json['Note'] === 'string' || typeof json['Information'] === 'string') {
		throw new MarketDataError(String(json['Note'] ?? json['Information']), 'alphavantage')
	}
	return json
}

export function createAlphaVantageProvider(apiKey: string): MarketProvider {
	return {
		id: 'alphavantage',
		label: 'Alpha Vantage',

		async getCandles(symbol, lookbackDays) {
			const ticker = normalizeSymbol(symbol)
			const json = await call(
				{
					function: 'TIME_SERIES_DAILY',
					symbol: ticker,
					outputsize: lookbackDays > 100 ? 'full' : 'compact',
				},
				apiKey
			)
			const series = json['Time Series (Daily)'] as
				| Record<string, Record<string, string>>
				| undefined
			if (!series) {
				throw new MarketDataError(
					`Alpha Vantage returned no daily series for ${ticker}.`,
					'alphavantage'
				)
			}
			const cutoff = Date.now() - lookbackDays * 24 * 60 * 60 * 1000
			return Object.entries(series)
				.filter(([date]) => new Date(`${date}T00:00:00Z`).getTime() >= cutoff)
				.map(([date, row]) => ({
					date,
					open: Number(row['1. open']),
					high: Number(row['2. high']),
					low: Number(row['3. low']),
					close: Number(row['4. close']),
					volume: Number(row['5. volume'] ?? 0),
				}))
				.filter((c) => Number.isFinite(c.close))
				.sort((a, b) => a.date.localeCompare(b.date))
		},

		async getQuote(symbol) {
			const ticker = normalizeSymbol(symbol)
			const json = await call({ function: 'GLOBAL_QUOTE', symbol: ticker }, apiKey)
			const q = json['Global Quote'] as Record<string, string> | undefined
			if (!q?.['05. price']) {
				throw new MarketDataError(`Alpha Vantage has no quote for ${ticker}.`, 'alphavantage')
			}
			const price = Number(q['05. price'])
			const previousClose = Number(q['08. previous close']) || price
			return {
				symbol: q['01. symbol'] ?? ticker,
				name: ticker,
				currency: 'USD',
				exchange: '',
				price,
				previousClose,
				change: price - previousClose,
				changePercent: previousClose === 0 ? 0 : ((price - previousClose) / previousClose) * 100,
				dayHigh: Number(q['03. high']) || null,
				dayLow: Number(q['04. low']) || null,
				marketState: null,
			} satisfies QuoteSnapshot
		},

		async search(query) {
			const json = await call({ function: 'SYMBOL_SEARCH', keywords: query }, apiKey)
			const matches = (json['bestMatches'] ?? []) as Array<Record<string, string>>
			return matches.map<SearchHit>((m) => ({
				symbol: m['1. symbol'] ?? '',
				name: m['2. name'] ?? '',
				exchange: m['4. region'] ?? '',
				type: m['3. type'] ?? '',
			}))
		},
	}
}

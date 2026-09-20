/** Finnhub provider - official, free tier, needs an API key. */

import type { Candle, QuoteSnapshot, SearchHit } from '#/lib/types'
import { MarketDataError, type MarketProvider, normalizeSymbol, toIsoDate } from './types'

const BASE = 'https://finnhub.io/api/v1'

async function call<T>(path: string, params: Record<string, string>, apiKey: string): Promise<T> {
	const url = new URL(`${BASE}${path}`)
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
	url.searchParams.set('token', apiKey)
	const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
	if (res.status === 403) {
		throw new MarketDataError(
			'Finnhub rejected the request - daily candles need a paid plan on some symbols.',
			'finnhub'
		)
	}
	if (!res.ok) throw new MarketDataError(`Finnhub responded ${res.status}.`, 'finnhub')
	return (await res.json()) as T
}

export function createFinnhubProvider(apiKey: string): MarketProvider {
	return {
		id: 'finnhub',
		label: 'Finnhub',

		async getCandles(symbol, lookbackDays) {
			const ticker = normalizeSymbol(symbol)
			const to = Math.floor(Date.now() / 1000)
			const from = to - lookbackDays * 24 * 60 * 60
			const json = await call<{
				s: string
				t?: number[]
				o?: number[]
				h?: number[]
				l?: number[]
				c?: number[]
				v?: number[]
			}>(
				'/stock/candle',
				{ symbol: ticker, resolution: 'D', from: String(from), to: String(to) },
				apiKey
			)

			if (json.s !== 'ok' || !json.t?.length) {
				throw new MarketDataError(`Finnhub returned no candles for ${ticker}.`, 'finnhub')
			}
			// Finnhub returns parallel arrays; a short one means a malformed bar,
			// which is dropped rather than silently zero-filled.
			const candles: Candle[] = []
			for (const [i, seconds] of json.t.entries()) {
				const close = json.c?.[i]
				if (close === undefined) continue
				candles.push({
					date: toIsoDate(new Date(seconds * 1000)),
					open: json.o?.[i] ?? close,
					high: json.h?.[i] ?? close,
					low: json.l?.[i] ?? close,
					close,
					volume: json.v?.[i] ?? 0,
				})
			}
			return candles.filter((c) => Number.isFinite(c.close) && c.close > 0)
		},

		async getQuote(symbol) {
			const ticker = normalizeSymbol(symbol)
			const q = await call<{
				c: number
				h: number
				l: number
				pc: number
				dp: number
			}>('/quote', { symbol: ticker }, apiKey)
			if (!q.c) throw new MarketDataError(`Finnhub has no quote for ${ticker}.`, 'finnhub')
			return {
				symbol: ticker,
				name: ticker,
				currency: 'USD',
				exchange: '',
				price: q.c,
				previousClose: q.pc,
				change: q.c - q.pc,
				changePercent: q.dp ?? (q.pc === 0 ? 0 : ((q.c - q.pc) / q.pc) * 100),
				dayHigh: q.h || null,
				dayLow: q.l || null,
				marketState: null,
			} satisfies QuoteSnapshot
		},

		async search(query) {
			const json = await call<{ result?: Array<Record<string, string>> }>(
				'/search',
				{ q: query },
				apiKey
			)
			return (json.result ?? []).slice(0, 12).map<SearchHit>((r) => ({
				symbol: r['symbol'] ?? '',
				name: r['description'] ?? r['symbol'] ?? '',
				exchange: '',
				type: r['type'] ?? '',
			}))
		},
	}
}

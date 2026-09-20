import type { Candle, ProviderId, QuoteSnapshot, SearchHit } from '#/lib/types'

export interface MarketProvider {
	id: ProviderId | 'demo'
	label: string
	/** Daily OHLCV, oldest first. */
	getCandles(symbol: string, lookbackDays: number): Promise<Candle[]>
	getQuote(symbol: string): Promise<QuoteSnapshot>
	search(query: string): Promise<SearchHit[]>
}

export class MarketDataError extends Error {
	constructor(
		message: string,
		readonly provider: string,
		override readonly cause?: unknown
	) {
		super(message)
		this.name = 'MarketDataError'
	}
}

export const normalizeSymbol = (symbol: string): string =>
	symbol.trim().toUpperCase().replace(/\s+/g, '')

export const toIsoDate = (d: Date): string => d.toISOString().slice(0, 10)

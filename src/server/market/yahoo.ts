/** Yahoo Finance provider - no API key, good daily history, unofficial. */

import YahooFinance from 'yahoo-finance2'
import type { Candle, QuoteSnapshot, SearchHit } from '#/lib/types'
import { MarketDataError, type MarketProvider, normalizeSymbol, toIsoDate } from './types'

let client: InstanceType<typeof YahooFinance> | null = null

function getClient() {
	if (!client) {
		client = new YahooFinance({
			suppressNotices: ['yahooSurvey', 'ripHistorical'],
		})
	}
	return client
}

export const yahooProvider: MarketProvider = {
	id: 'yahoo',
	label: 'Yahoo Finance',

	async getCandles(symbol, lookbackDays) {
		const ticker = normalizeSymbol(symbol)
		const period1 = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000)
		try {
			const result = await getClient().chart(ticker, {
				period1,
				interval: '1d',
			})
			const candles: Candle[] = []
			for (const q of result.quotes) {
				if (q.close === null || q.open === null || q.high === null || q.low === null) continue
				candles.push({
					date: toIsoDate(new Date(q.date)),
					open: q.open,
					high: q.high,
					low: q.low,
					close: q.close,
					volume: q.volume ?? 0,
				})
			}
			if (candles.length === 0) {
				throw new MarketDataError(`Yahoo returned no price history for ${ticker}.`, 'yahoo')
			}
			return candles
		} catch (error) {
			if (error instanceof MarketDataError) throw error
			throw new MarketDataError(`Yahoo Finance could not load ${ticker}.`, 'yahoo', error)
		}
	},

	async getQuote(symbol) {
		const ticker = normalizeSymbol(symbol)
		try {
			const q = await getClient().quote(ticker)
			if (!q || typeof q.regularMarketPrice !== 'number') {
				throw new MarketDataError(`Yahoo has no quote for ${ticker}.`, 'yahoo')
			}
			const price = q.regularMarketPrice
			const previousClose = q.regularMarketPreviousClose ?? price
			return {
				symbol: q.symbol ?? ticker,
				name: q.longName ?? q.shortName ?? ticker,
				currency: q.currency ?? 'USD',
				exchange: q.fullExchangeName ?? '',
				price,
				previousClose,
				change: price - previousClose,
				changePercent:
					q.regularMarketChangePercent ??
					(previousClose === 0 ? 0 : ((price - previousClose) / previousClose) * 100),
				dayHigh: q.regularMarketDayHigh ?? null,
				dayLow: q.regularMarketDayLow ?? null,
				marketState: q.marketState ?? null,
			} satisfies QuoteSnapshot
		} catch (error) {
			if (error instanceof MarketDataError) throw error
			throw new MarketDataError(`Yahoo Finance could not quote ${ticker}.`, 'yahoo', error)
		}
	},

	async search(query) {
		try {
			const res = await getClient().search(query, {
				quotesCount: 12,
				newsCount: 0,
			})
			const hits: SearchHit[] = []
			for (const q of res.quotes) {
				if (!('symbol' in q) || typeof q.symbol !== 'string') continue
				const type = 'quoteType' in q && typeof q.quoteType === 'string' ? q.quoteType : ''
				if (type === 'OPTION' || type === 'FUTURE') continue
				hits.push({
					symbol: q.symbol,
					name:
						('longname' in q && typeof q.longname === 'string' && q.longname) ||
						('shortname' in q && typeof q.shortname === 'string' && q.shortname) ||
						q.symbol,
					exchange: 'exchange' in q && typeof q.exchange === 'string' ? q.exchange : '',
					type,
				})
			}
			return hits
		} catch (error) {
			throw new MarketDataError('Yahoo Finance search failed.', 'yahoo', error)
		}
	},
}

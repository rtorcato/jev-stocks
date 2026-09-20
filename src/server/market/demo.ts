/**
 * Deterministic offline data.
 *
 * Used when "offline demo data" is enabled in settings, and as an automatic
 * fallback when a live provider cannot be reached (behind a firewall, rate
 * limited, offline on a plane). The series is seeded from the ticker, so the
 * same symbol always produces the same chart - which also makes the indicator
 * math testable without a network.
 *
 * It is always labelled as simulated in the UI. It is never presented as real.
 */

import { subDays } from '@rtorcato/js-common/date'
import type { Candle, QuoteSnapshot, SearchHit } from '#/lib/types'
import { type MarketProvider, normalizeSymbol, toIsoDate } from './types'

/** mulberry32 - small, fast, deterministic. */
function makeRng(seed: number) {
	let a = seed >>> 0
	return () => {
		a = (a + 0x6d2b79f5) >>> 0
		let t = Math.imul(a ^ (a >>> 15), 1 | a)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

function seedFrom(symbol: string): number {
	let h = 2166136261
	for (let i = 0; i < symbol.length; i++) {
		h ^= symbol.charCodeAt(i)
		h = Math.imul(h, 16777619)
	}
	return h >>> 0
}

/** Box-Muller normal from two uniforms. */
function normal(rng: () => number): number {
	const u = Math.max(rng(), 1e-9)
	const v = rng()
	return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/** The last `count` weekdays, oldest first. */
function weekdaysEndingToday(count: number): Date[] {
	const dates: Date[] = []
	let cursor = new Date()
	cursor.setUTCHours(0, 0, 0, 0)
	while (dates.length < count) {
		const day = cursor.getUTCDay()
		if (day !== 0 && day !== 6) dates.push(new Date(cursor))
		cursor = subDays(cursor, 1)
	}
	return dates.reverse()
}

function generate(symbol: string, days: number): Candle[] {
	const ticker = normalizeSymbol(symbol)
	const rng = makeRng(seedFrom(ticker))
	let price = 20 + rng() * 380
	let drift = (rng() - 0.45) * 0.0015
	let vol = 0.011 + rng() * 0.022

	const candles: Candle[] = []
	const baseVolume = 400_000 + (seedFrom(ticker) % 3_000_000)

	for (const [i, date] of weekdaysEndingToday(days).entries()) {
		// An occasional regime shift keeps trends, ranges and volatility
		// clusters in the data rather than pure random walk.
		if (i > 0 && rng() < 0.012) {
			drift = (rng() - 0.45) * 0.0025
			vol = 0.008 + rng() * 0.03
		}
		const shock = normal(rng) * vol
		const open = price
		const close = Math.max(0.5, open * (1 + drift + shock))
		const wick = Math.abs(normal(rng)) * vol * open * 0.6
		candles.push({
			date: toIsoDate(date),
			open: Number(open.toFixed(2)),
			high: Number((Math.max(open, close) + wick).toFixed(2)),
			low: Number(Math.max(0.2, Math.min(open, close) - wick).toFixed(2)),
			close: Number(close.toFixed(2)),
			volume: Math.round(baseVolume * (0.6 + rng() * 0.9) * (1 + Math.abs(shock) * 22)),
		})
		price = close
	}
	return candles
}

export const demoProvider: MarketProvider = {
	id: 'demo',
	label: 'Offline demo data (simulated)',

	async getCandles(symbol, lookbackDays) {
		return generate(symbol, Math.max(260, Math.min(lookbackDays, 1500)))
	},

	async getQuote(symbol) {
		const ticker = normalizeSymbol(symbol)
		const candles = generate(ticker, 260)
		const last = candles.at(-1)
		const prev = candles.at(-2)
		if (!last || !prev) {
			throw new Error(`Could not generate demo data for ${ticker}.`)
		}
		return {
			symbol: ticker,
			name: `${ticker} (simulated)`,
			currency: 'USD',
			exchange: 'DEMO',
			price: last.close,
			previousClose: prev.close,
			change: last.close - prev.close,
			changePercent: ((last.close - prev.close) / prev.close) * 100,
			dayHigh: last.high,
			dayLow: last.low,
			marketState: 'CLOSED',
		} satisfies QuoteSnapshot
	},

	async search(query) {
		const q = normalizeSymbol(query)
		if (!q) return []
		return [
			{ symbol: q, name: `${q} (simulated)`, exchange: 'DEMO', type: 'EQUITY' },
		] satisfies SearchHit[]
	},
}

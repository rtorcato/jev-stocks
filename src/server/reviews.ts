/**
 * Review history and calibration.
 *
 * Every review is saved with the probability it asserted and the horizon it
 * asserted it over. Once that many sessions have elapsed the outcome is
 * resolved from real prices and scored.
 *
 * This is the part that makes the app honest. A forecast nobody scores is
 * entertainment; Jev returns calibrated probabilities, so the right measure is
 * a Brier score against a 50/50 baseline, not a win-loss record.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { nowIso } from '@rtorcato/js-common/datetime'
import { safeJsonParse } from '@rtorcato/js-common/json'
import type { CalibrationSummary, Candle, StockReview } from '#/lib/types'

const REVIEWS_FILE = join(process.cwd(), '.data', 'reviews.json')
const MAX_REVIEWS = 500

let cache: StockReview[] | null = null

async function readAll(): Promise<StockReview[]> {
	if (cache) return cache
	const raw = await readFile(REVIEWS_FILE, 'utf8').catch(() => null)
	const parsed = raw ? safeJsonParse<StockReview[]>(raw) : null
	cache = Array.isArray(parsed) ? parsed : []
	return cache
}

async function writeAll(reviews: StockReview[]): Promise<void> {
	cache = reviews.slice(-MAX_REVIEWS)
	await mkdir(dirname(REVIEWS_FILE), { recursive: true })
	await writeFile(REVIEWS_FILE, `${JSON.stringify(cache, null, 2)}\n`, 'utf8')
}

export async function saveReview(review: StockReview): Promise<void> {
	const all = await readAll()
	await writeAll([...all, review])
}

export async function listReviews(symbol?: string): Promise<StockReview[]> {
	const all = await readAll()
	const filtered = symbol ? all.filter((r) => r.symbol === symbol.toUpperCase()) : all
	return [...filtered].reverse()
}

export async function getReview(id: string): Promise<StockReview | null> {
	const all = await readAll()
	return all.find((r) => r.id === id) ?? null
}

export async function deleteReview(id: string): Promise<void> {
	const all = await readAll()
	await writeAll(all.filter((r) => r.id !== id))
}

/**
 * Resolve any review whose horizon has elapsed, using real closes.
 *
 * `loadCandles` is injected so this module stays free of provider concerns and
 * stays testable with a fixture.
 */
export async function resolveOutcomes(
	loadCandles: (symbol: string) => Promise<Candle[]>
): Promise<{ resolved: number; stillPending: number }> {
	const all = await readAll()
	const pending = all.filter((r) => !r.outcome)
	if (pending.length === 0) {
		return { resolved: 0, stillPending: 0 }
	}

	const bySymbol = new Map<string, StockReview[]>()
	for (const r of pending) {
		const list = bySymbol.get(r.symbol) ?? []
		list.push(r)
		bySymbol.set(r.symbol, list)
	}

	let resolved = 0
	let stillPending = 0

	for (const [symbol, reviews] of bySymbol) {
		let candles: Candle[]
		try {
			candles = await loadCandles(symbol)
		} catch {
			stillPending += reviews.length
			continue
		}
		const indexByDate = new Map(candles.map((c, i) => [c.date, i]))

		for (const review of reviews) {
			const startIndex = indexByDate.get(review.asOf)
			if (startIndex === undefined) {
				stillPending += 1
				continue
			}
			const targetIndex = startIndex + review.horizonDays
			if (targetIndex >= candles.length) {
				stillPending += 1
				continue
			}
			const target = candles[targetIndex]
			if (target === undefined) {
				stillPending += 1
				continue
			}
			const realizedChangePct =
				review.priceAtReview === 0
					? 0
					: ((target.close - review.priceAtReview) / review.priceAtReview) * 100
			const wentUp = target.close > review.priceAtReview
			const p = review.forecast.upProbability
			review.outcome = {
				resolvedAt: nowIso(),
				targetDate: target.date,
				priceAtResolution: target.close,
				realizedChangePct: Number(realizedChangePct.toFixed(3)),
				directionCorrect: wentUp === p >= 0.5,
				brier: Number(((p - (wentUp ? 1 : 0)) ** 2).toFixed(5)),
			}
			resolved += 1
		}
	}

	if (resolved > 0) await writeAll(all)
	return { resolved, stillPending }
}

const BUCKETS: Array<{ label: string; lower: number; upper: number }> = [
	{ label: '0-20%', lower: 0, upper: 0.2 },
	{ label: '20-40%', lower: 0.2, upper: 0.4 },
	{ label: '40-60%', lower: 0.4, upper: 0.6 },
	{ label: '60-80%', lower: 0.6, upper: 0.8 },
	{ label: '80-100%', lower: 0.8, upper: 1.0001 },
]

export async function calibration(): Promise<CalibrationSummary> {
	const all = await readAll()
	const done = all.filter((r) => r.outcome)

	const buckets = BUCKETS.map((b) => {
		const inBucket = done.filter(
			(r) => r.forecast.upProbability >= b.lower && r.forecast.upProbability < b.upper
		)
		const predicted =
			inBucket.length === 0
				? (b.lower + Math.min(b.upper, 1)) / 2
				: inBucket.reduce((acc, r) => acc + r.forecast.upProbability, 0) / inBucket.length
		const actual =
			inBucket.length === 0
				? null
				: inBucket.filter((r) => (r.outcome?.realizedChangePct ?? 0) > 0).length / inBucket.length
		return {
			label: b.label,
			lower: b.lower,
			upper: Math.min(b.upper, 1),
			count: inBucket.length,
			predicted: Number(predicted.toFixed(4)),
			actual: actual === null ? null : Number(actual.toFixed(4)),
		}
	})

	return {
		totalReviews: all.length,
		resolved: done.length,
		pending: all.length - done.length,
		directionalAccuracy:
			done.length === 0
				? null
				: Number((done.filter((r) => r.outcome?.directionCorrect).length / done.length).toFixed(4)),
		brierScore:
			done.length === 0
				? null
				: Number(
						(done.reduce((acc, r) => acc + (r.outcome?.brier ?? 0), 0) / done.length).toFixed(4)
					),
		baselineBrier: 0.25,
		buckets,
	}
}

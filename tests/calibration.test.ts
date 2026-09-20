import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Candle, StockReview } from '#/lib/types'

/**
 * The review store keys off process.cwd(), so each run gets its own temp
 * directory and the module is imported after the chdir.
 */
let store: typeof import('#/server/reviews')
let dir: string
const originalCwd = process.cwd()

beforeAll(async () => {
	dir = await mkdtemp(join(tmpdir(), 'jevstocks-'))
	process.chdir(dir)
	store = await import('#/server/reviews')
})

afterAll(async () => {
	process.chdir(originalCwd)
	await rm(dir, { recursive: true, force: true })
})

function candles(closes: number[]): Candle[] {
	return closes.map((close, i) => ({
		date: new Date(Date.UTC(2025, 0, 6 + i)).toISOString().slice(0, 10),
		open: close,
		high: close,
		low: close,
		close,
		volume: 1000,
	}))
}

function review(id: string, asOf: string, price: number, upProbability: number): StockReview {
	return {
		id,
		symbol: 'TEST',
		asOf,
		createdAt: new Date().toISOString(),
		horizonDays: 5,
		engine: 'jev',
		model: 'jev-latest',
		priceAtReview: price,
		provider: 'test',
		triage: {
			regime: { choice: 'range_bound', confidence: 0.5, probabilities: { range_bound: 0.5 } },
			tradeable: 0.5,
			opportunity: { score: 1, max: 3, confidence: 0.5, legend: {} },
			informative: {
				trend: 0.5,
				momentum: 0.5,
				volatility: 0.5,
				participation: 0.5,
				structure: 0.5,
			},
		},
		dimensions: [],
		forecast: {
			symbol: 'TEST',
			asOf,
			horizonDays: 5,
			engine: 'jev',
			model: 'jev-latest',
			upProbability,
			bigMoveProbability: 0.3,
			volumeConfirmsProbability: 0.5,
			regime: { choice: 'range_bound', confidence: 0.5, probabilities: { range_bound: 0.5 } },
			resolution: { choice: 'stall', confidence: 0.5, probabilities: { stall: 0.5 } },
			conviction: { score: 2, max: 3, confidence: 0.6, legend: {} },
			drawdownRisk: { score: 1, max: 3, confidence: 0.6, legend: {} },
			trendQuality: { score: 1, max: 3, confidence: 0.6, legend: {} },
			overextension: { score: 2, max: 4, confidence: 0.6, legend: {} },
			signalScore: (upProbability - 0.5) * 100,
			signal: upProbability > 0.5 ? 'buy' : 'sell',
			expectedMovePct: 1,
			projection: { low: price * 0.97, base: price, high: price * 1.03 },
			usage: null,
			latencyMs: 10,
			notes: [],
		},
		usage: null,
		latencyMs: 10,
		notes: [],
		outcome: null,
	}
}

// A 12-session series starting 2025-01-06. Index 0 is 100, index 5 is 110.
const PRICES = candles([100, 101, 103, 102, 105, 110, 111, 109, 108, 104, 100, 99])

describe('review store', () => {
	it('starts empty and returns reviews newest first', async () => {
		expect(await store.listReviews()).toEqual([])
		await store.saveReview(review('a', '2025-01-06', 100, 0.8))
		await store.saveReview(review('b', '2025-01-07', 101, 0.2))
		const all = await store.listReviews()
		expect(all.map((r) => r.id)).toEqual(['b', 'a'])
	})

	it('filters by symbol', async () => {
		expect(await store.listReviews('OTHER')).toEqual([])
		expect((await store.listReviews('TEST')).length).toBe(2)
	})
})

describe('resolveOutcomes', () => {
	it('settles a review once its horizon has elapsed', async () => {
		const result = await store.resolveOutcomes(async () => PRICES)
		expect(result.resolved).toBe(2)

		const [b, a] = await store.listReviews()
		if (!a || !b) throw new Error('expected both reviews to be stored')
		// 'a': 2025-01-06 at 100, five sessions later the close is 110 - up, and it
		// predicted 0.8 up, so it was right and its Brier is (0.8 - 1)^2 = 0.04.
		expect(a.outcome?.priceAtResolution).toBe(110)
		expect(a.outcome?.directionCorrect).toBe(true)
		expect(a.outcome?.brier).toBeCloseTo(0.04, 5)
		expect(a.outcome?.realizedChangePct).toBeCloseTo(10)

		// 'b': 2025-01-07 at 101, five sessions later the close is 111 - also up,
		// but it predicted 0.2 up, so it was wrong: (0.2 - 1)^2 = 0.64.
		expect(b.outcome?.directionCorrect).toBe(false)
		expect(b.outcome?.brier).toBeCloseTo(0.64, 5)
	})

	it('leaves a review pending when the horizon has not elapsed yet', async () => {
		await store.saveReview(review('c', '2025-01-17', 99, 0.6))
		const result = await store.resolveOutcomes(async () => PRICES)
		expect(result.resolved).toBe(0)
		expect(result.stillPending).toBe(1)
		expect((await store.listReviews()).find((r) => r.id === 'c')?.outcome).toBeNull()
	})

	it('leaves everything pending when prices cannot be loaded', async () => {
		const result = await store.resolveOutcomes(async () => {
			throw new Error('offline')
		})
		expect(result.resolved).toBe(0)
		expect(result.stillPending).toBe(1)
	})
})

describe('calibration', () => {
	it('scores accuracy and Brier over settled reviews only', async () => {
		const summary = await store.calibration()
		expect(summary.totalReviews).toBe(3)
		expect(summary.resolved).toBe(2)
		expect(summary.pending).toBe(1)
		expect(summary.directionalAccuracy).toBeCloseTo(0.5)
		expect(summary.brierScore).toBeCloseTo((0.04 + 0.64) / 2, 4)
		expect(summary.baselineBrier).toBe(0.25)
	})

	it('bins predictions and reports the realised rate per bucket', async () => {
		const summary = await store.calibration()
		const low = summary.buckets.find((b) => b.label === '20-40%')
		const high = summary.buckets.find((b) => b.label === '80-100%')
		expect(low?.count).toBe(1)
		expect(high?.count).toBe(1)
		// Both settled reviews actually went up, so each bucket's realised rate is 1.
		expect(low?.actual).toBe(1)
		expect(high?.actual).toBe(1)
		// An untouched bucket reports null rather than a misleading zero.
		expect(summary.buckets.find((b) => b.label === '40-60%')?.actual).toBeNull()
	})

	it('drops a deleted review from the history and the score', async () => {
		await store.deleteReview('b')
		const summary = await store.calibration()
		expect(summary.totalReviews).toBe(2)
		expect(summary.resolved).toBe(1)
		expect(summary.brierScore).toBeCloseTo(0.04, 4)
		expect(summary.directionalAccuracy).toBe(1)
	})
})

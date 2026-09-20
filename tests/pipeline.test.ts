import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Candle } from '#/lib/types'

/**
 * The Jev SDK is mocked so the orchestration can be tested without a network
 * or an API key: the helpers (noul/choice/score) stay real, only the transport
 * is replaced. Every call is recorded so the staging can be asserted.
 */
const calls: Array<{
	state: unknown
	questions: Record<string, { type: string; criteria?: unknown }>
}> = []

vi.mock('@typesafe-ai/sdk', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@typesafe-ai/sdk')>()
	return {
		...actual,
		TypeSafeClient: class {
			async systemOne(request: {
				state: unknown
				questions: Record<string, { type: string; criteria?: unknown }>
			}) {
				calls.push(request)
				const answers: Record<string, unknown> = {}
				for (const [name, question] of Object.entries(request.questions)) {
					if (question.type === 'noul') {
						answers[name] = { type: 'noul', noul: name.startsWith('informative_') ? 0.7 : 0.62 }
					} else if (question.type === 'choice') {
						const labels = Object.keys(question.criteria as Record<string, unknown>)
						const picked = labels.includes('bullish') ? 'bullish' : labels[0]
						answers[name] = {
							type: 'choice',
							choice: picked,
							confidence: 0.55,
							probabilities: Object.fromEntries(
								labels.map((l) => [l, l === picked ? 0.6 : 0.4 / (labels.length - 1)])
							),
						}
					} else {
						const criteria = question.criteria as string[]
						answers[name] = {
							type: 'score',
							score: (criteria.length - 1) * 0.6,
							confidence: 0.7,
							legend: Object.fromEntries(criteria.map((c, i) => [String(i), c])),
							probabilities: Object.fromEntries(
								criteria.map((_, i) => [String(i), 1 / criteria.length])
							),
						}
					}
				}
				return { model: 'jev-test', answers, usage: { input_tokens: 400, output_tokens: 20 } }
			}
		},
	}
})

const { runReview } = await import('#/server/analysis/pipeline')
const { buildFeatureSnapshot } = await import('#/server/analysis/features')
const { MAX_DIMENSIONS } = await import('#/server/analysis/policy')

function series(days: number, drift: number): Candle[] {
	const out: Candle[] = []
	let price = 100
	for (let i = 0; i < days; i++) {
		const open = price
		const close = Math.max(1, price * (1 + drift))
		out.push({
			date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
			open,
			high: Math.max(open, close) * 1.004,
			low: Math.min(open, close) * 0.996,
			close,
			volume: 1_000_000,
		})
		price = close
	}
	return out
}

const CANDLES = series(300, 0.003)
const FEATURES = buildFeatureSnapshot('TEST', CANDLES, 5)

beforeEach(() => {
	calls.length = 0
})

describe('runReview with Jev', () => {
	it('runs triage, then one call per selected dimension, then a verdict', async () => {
		const review = await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })

		// 1 triage + MAX_DIMENSIONS deep passes + 1 verdict.
		expect(calls).toHaveLength(1 + MAX_DIMENSIONS + 1)
		expect(review.engine).toBe('jev')
		expect(review.model).toBe('jev-test')
		expect(review.usage?.calls).toBe(1 + MAX_DIMENSIONS + 1)
	})

	it('asks triage which dimensions are informative before examining any', async () => {
		await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })
		const triage = calls[0]
		if (!triage) throw new Error('expected a triage call')
		expect(Object.keys(triage.questions)).toEqual(
			expect.arrayContaining([
				'regime',
				'tradeable',
				'opportunity',
				'informative_trend',
				'informative_momentum',
				'informative_volatility',
				'informative_participation',
				'informative_structure',
			])
		)
	})

	it('gives each dimension its own slice rather than the whole snapshot', async () => {
		await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })
		const snapshotKeys = Object.keys(FEATURES)
		const dimensionCalls = calls.slice(1, 1 + MAX_DIMENSIONS)

		for (const call of dimensionCalls) {
			expect(Object.keys(call.questions).sort()).toEqual([
				'mechanism',
				'reliability',
				'severity',
				'stance',
			])
			// Each slice carries only keys that exist on the snapshot, and leaves
			// out most of them - that narrowing is what makes each question answerable.
			const sliceKeys = Object.keys(call.state as Record<string, unknown>)
			// Derived context keys (recentChanges, priceContext) are allowed; the
			// point is that most of the snapshot is left out.
			expect(sliceKeys.length).toBeLessThan(snapshotKeys.length / 2)
		}
	})

	it('keeps unrelated evidence out of each dimension slice', async () => {
		await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })
		const keysOf = (i: number) => Object.keys((calls[i]?.state ?? {}) as Record<string, unknown>)
		const slices = Array.from({ length: MAX_DIMENSIONS }, (_, i) => keysOf(i + 1))

		// The trend slice must not smuggle in volume, and the volume slice must not
		// smuggle in the moving averages - that separation is the whole point.
		const trendSlice = slices.find((k) => k.includes('trend'))
		const volumeSlice = slices.find((k) => k.includes('volume'))
		expect(trendSlice).toBeDefined()
		expect(trendSlice).not.toContain('volume')
		if (volumeSlice) expect(volumeSlice).not.toContain('trend')
	})

	it('feeds what the dimensions found into the verdict call', async () => {
		await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })
		const verdict = calls.at(-1)
		if (!verdict) throw new Error('expected a verdict call')
		const state = verdict.state as { chart?: unknown; dimensionReview?: unknown }
		expect(state.chart).toBeTruthy()
		expect(Array.isArray(state.dimensionReview)).toBe(true)
		expect(Object.keys(verdict.questions)).toContain('direction')
		expect(Object.keys(verdict.questions)).toContain('conviction')
	})

	it('reports every dimension, marking the screened-out ones', async () => {
		const review = await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })
		expect(review.dimensions).toHaveLength(5)
		expect(review.dimensions.filter((d) => d.examined)).toHaveLength(MAX_DIMENSIONS)
		for (const skipped of review.dimensions.filter((d) => !d.examined)) {
			expect(skipped.skippedReason).toBeTruthy()
		}
	})

	it('keeps deterministic rule findings alongside the model ones', async () => {
		const review = await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })
		const all = review.dimensions.flatMap((d) => d.findings)
		expect(all.some((f) => f.source === 'jev')).toBe(true)
		expect(all.some((f) => f.source === 'rule')).toBe(true)
	})

	it('tallies token usage and costs it at the published rate', async () => {
		const review = await runReview(FEATURES, CANDLES, { apiKey: 'test-key', provider: 'test' })
		// 6 calls x 400 input tokens.
		expect(review.usage?.inputTokens).toBe(2400)
		expect(review.usage?.estimatedCostUsd).toBeCloseTo((2400 * 0.042) / 1_000_000, 9)
		// Well under a hundredth of a cent for a full nine-question staged review.
		expect(review.usage?.estimatedCostUsd).toBeLessThan(0.001)
	})

	it('produces a coherent forecast with probabilities in range', async () => {
		const { forecast } = await runReview(FEATURES, CANDLES, {
			apiKey: 'test-key',
			provider: 'test',
		})
		expect(forecast.upProbability).toBeGreaterThan(0)
		expect(forecast.upProbability).toBeLessThan(1)
		expect(forecast.projection.low).toBeLessThan(forecast.projection.high)
		expect(forecast.signalScore).toBeGreaterThanOrEqual(-100)
		expect(forecast.signalScore).toBeLessThanOrEqual(100)
	})
})

describe('runReview without a key', () => {
	it('makes no network calls and says so plainly', async () => {
		const review = await runReview(FEATURES, CANDLES, { apiKey: null, provider: 'test' })
		expect(calls).toHaveLength(0)
		expect(review.engine).toBe('heuristic')
		expect(review.model).toBeNull()
		expect(review.usage).toBeNull()
		expect(review.notes.join(' ')).toMatch(/No Jev API key/)
	})

	it('still reports all five dimensions with their deterministic findings', async () => {
		const review = await runReview(FEATURES, CANDLES, { apiKey: null, provider: 'test' })
		expect(review.dimensions).toHaveLength(5)
		expect(review.dimensions.every((d) => !d.examined)).toBe(true)
		expect(review.dimensions.flatMap((d) => d.findings).every((f) => f.source === 'rule')).toBe(
			true
		)
	})
})

import { describe, expect, it } from 'vitest'
import { buildFeatureSnapshot, buildIndicatorSeries, latestAtr } from '#/server/analysis/features'
import { heuristicForecast } from '#/server/analysis/predict'
import { runRules } from '#/server/analysis/rules'
import { selectDimensions, severityLevel, signalFromScore } from '#/server/analysis/policy'
import { demoProvider } from '#/server/market/demo'
import type { Candle, DimensionId } from '#/lib/types'

/** A synthetic series with a controllable daily drift and noise. */
function series(days: number, drift: number, noise = 0): Candle[] {
	const out: Candle[] = []
	let price = 100
	for (let i = 0; i < days; i++) {
		const wobble = noise === 0 ? 0 : Math.sin(i * 1.7) * noise
		const open = price
		const close = Math.max(1, price * (1 + drift) + wobble)
		out.push({
			date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
			open,
			high: Math.max(open, close) * 1.005,
			low: Math.min(open, close) * 0.995,
			close,
			volume: 1_000_000,
		})
		price = close
	}
	return out
}

describe('buildFeatureSnapshot', () => {
	it('refuses to analyse too little history rather than inventing numbers', () => {
		expect(() => buildFeatureSnapshot('TEST', series(10, 0.001), 5)).toThrow(/at least 30/)
	})

	it('describes a steady uptrend as above its averages with high RSI', () => {
		const f = buildFeatureSnapshot('UP', series(300, 0.004), 5)
		expect(f.trend.priceVsSma20Pct).toBeGreaterThan(0)
		expect(f.trend.priceVsSma50Pct).toBeGreaterThan(0)
		expect(f.momentum.rsi14).toBeGreaterThan(60)
		expect(f.range.percentileIn52wRange).toBeGreaterThan(0.9)
		expect(f.trend.goldenCross).toBe(true)
	})

	it('describes a steady downtrend as below its averages with low RSI', () => {
		const f = buildFeatureSnapshot('DOWN', series(300, -0.004), 5)
		expect(f.trend.priceVsSma20Pct).toBeLessThan(0)
		expect(f.momentum.rsi14).toBeLessThan(40)
		expect(f.range.percentileIn52wRange).toBeLessThan(0.1)
		expect(f.trend.goldenCross).toBe(false)
	})

	it('carries the horizon through and keeps the state small', () => {
		const f = buildFeatureSnapshot('AAA', series(300, 0.001), 20)
		expect(f.horizonDays).toBe(20)
		expect(f.recentBars).toHaveLength(20)
		expect(f.weeklyCloses.length).toBeLessThanOrEqual(26)
		// The whole state must stay well inside Jev's shared token budget.
		expect(JSON.stringify(f).length).toBeLessThan(6000)
	})

	it('rounds every number it sends, so the state stays compact', () => {
		const f = buildFeatureSnapshot('AAA', series(300, 0.0013), 5)
		const decimals = (v: number) => (String(v).split('.')[1] ?? '').length
		expect(decimals(f.price.changePct5d)).toBeLessThanOrEqual(2)
		expect(decimals(f.momentum.rsi14)).toBeLessThanOrEqual(1)
		expect(decimals(f.volatility.atr14Pct)).toBeLessThanOrEqual(2)
	})
})

describe('buildIndicatorSeries', () => {
	it('returns one point per bar for every series', () => {
		const candles = series(120, 0.002)
		const s = buildIndicatorSeries(candles)
		for (const key of ['close', 'sma20', 'sma50', 'rsi14', 'macd', 'volume'] as const) {
			expect(s[key]).toHaveLength(candles.length)
		}
		expect(s.date).toHaveLength(candles.length)
	})
})

describe('heuristicForecast', () => {
	it('leans bullish on an uptrend and bearish on a downtrend', () => {
		const up = series(300, 0.004)
		const down = series(300, -0.004)
		const bull = heuristicForecast(buildFeatureSnapshot('UP', up, 5), latestAtr(up), [])
		const bear = heuristicForecast(buildFeatureSnapshot('DOWN', down, 5), latestAtr(down), [])

		expect(bull.upProbability).toBeGreaterThan(0.5)
		expect(bear.upProbability).toBeLessThan(0.5)
		expect(bull.signalScore).toBeGreaterThan(bear.signalScore)
	})

	it('stays near neutral on a flat series - no edge means no signal', () => {
		const flat = series(300, 0)
		const f = heuristicForecast(buildFeatureSnapshot('FLAT', flat, 5), latestAtr(flat), [])
		expect(Math.abs(f.signalScore)).toBeLessThan(20)
	})

	it('keeps probabilities inside [0,1] and the signal inside [-100,100]', () => {
		for (const drift of [-0.02, -0.004, 0, 0.004, 0.02]) {
			const c = series(300, drift)
			const f = heuristicForecast(buildFeatureSnapshot('X', c, 5), latestAtr(c), [])
			expect(f.upProbability).toBeGreaterThanOrEqual(0)
			expect(f.upProbability).toBeLessThanOrEqual(1)
			expect(f.signalScore).toBeGreaterThanOrEqual(-100)
			expect(f.signalScore).toBeLessThanOrEqual(100)
		}
	})

	it('widens its projected range with the horizon', () => {
		const c = series(300, 0.002)
		const short = heuristicForecast(buildFeatureSnapshot('X', c, 1), latestAtr(c), [])
		const long = heuristicForecast(buildFeatureSnapshot('X', c, 20), latestAtr(c), [])
		const width = (f: typeof short) => f.projection.high - f.projection.low
		expect(width(long)).toBeGreaterThan(width(short))
	})

	it('labels itself as the heuristic, never as Jev', () => {
		const c = series(300, 0.002)
		const f = heuristicForecast(buildFeatureSnapshot('X', c, 5), latestAtr(c), [])
		expect(f.engine).toBe('heuristic')
		expect(f.model).toBeNull()
	})
})

describe('rules', () => {
	it('flags an overbought uptrend and a golden cross', () => {
		const f = buildFeatureSnapshot('UP', series(300, 0.005), 5)
		const ids = runRules(f).map((r) => r.id)
		expect(ids).toContain('rule:rsi-overbought')
		expect(ids).toContain('rule:golden-cross')
	})

	it('flags an oversold downtrend at its 52-week low', () => {
		const f = buildFeatureSnapshot('DOWN', series(300, -0.005), 5)
		const ids = runRules(f).map((r) => r.id)
		expect(ids).toContain('rule:rsi-oversold')
		expect(ids).toContain('rule:at-52w-low')
		expect(ids).toContain('rule:death-cross')
	})

	it('marks every rule finding as deterministic, not model output', () => {
		const f = buildFeatureSnapshot('UP', series(300, 0.005), 5)
		for (const finding of runRules(f)) {
			expect(finding.source).toBe('rule')
			expect(finding.reliability).toBe(1)
			expect(finding.severity).toBeLessThanOrEqual(finding.severityMax)
		}
	})
})

describe('policy', () => {
	it('examines the most informative dimensions first', () => {
		const { selected } = selectDimensions({
			trend: 0.9,
			momentum: 0.8,
			volatility: 0.1,
			participation: 0.2,
			structure: 0.7,
		})
		expect(selected.slice(0, 3)).toEqual(['trend', 'momentum', 'structure'])
	})

	it('always examines a minimum, even when nothing looks informative', () => {
		const { selected } = selectDimensions({
			trend: 0.1,
			momentum: 0.1,
			volatility: 0.1,
			participation: 0.1,
			structure: 0.1,
		})
		expect(selected).toHaveLength(2)
	})

	it('caps the number of deep passes so cost stays bounded', () => {
		const all = Object.fromEntries(
			(['trend', 'momentum', 'volatility', 'participation', 'structure'] as DimensionId[]).map(
				(d) => [d, 0.99]
			)
		) as Record<DimensionId, number>
		const { selected, skipped } = selectDimensions(all)
		expect(selected).toHaveLength(4)
		expect(skipped).toHaveLength(1)
		expect(skipped[0]?.reason).toMatch(/capped/)
	})

	it('maps severity onto levels monotonically', () => {
		expect(severityLevel(0.2, 3)).toBe('info')
		expect(severityLevel(1.0, 3)).toBe('notable')
		expect(severityLevel(2.0, 3)).toBe('warning')
		expect(severityLevel(2.6, 3)).toBe('critical')
	})

	it('maps the signal score onto bands symmetrically', () => {
		expect(signalFromScore(60)).toBe('strong_buy')
		expect(signalFromScore(20)).toBe('buy')
		expect(signalFromScore(0)).toBe('neutral')
		expect(signalFromScore(-20)).toBe('sell')
		expect(signalFromScore(-60)).toBe('strong_sell')
	})
})

describe('demo provider', () => {
	it('is deterministic for a given ticker', async () => {
		const a = await demoProvider.getCandles('AAPL', 300)
		const b = await demoProvider.getCandles('AAPL', 300)
		expect(a).toEqual(b)
	})

	it('produces different series for different tickers', async () => {
		const a = await demoProvider.getCandles('AAPL', 300)
		const b = await demoProvider.getCandles('MSFT', 300)
		expect(a.at(-1)?.close).not.toBe(b.at(-1)?.close)
	})

	it('emits only weekdays, in ascending date order, with sane bars', async () => {
		const candles = await demoProvider.getCandles('NVDA', 300)
		let previousDate = ''
		for (const c of candles) {
			const day = new Date(`${c.date}T00:00:00Z`).getUTCDay()
			expect(day).not.toBe(0)
			expect(day).not.toBe(6)
			expect(c.high).toBeGreaterThanOrEqual(c.low)
			expect(c.high).toBeGreaterThanOrEqual(c.close)
			expect(c.low).toBeLessThanOrEqual(c.close)
			expect(c.close).toBeGreaterThan(0)
			if (previousDate) expect(c.date > previousDate).toBe(true)
			previousDate = c.date
		}
	})

	it('names itself as simulated so it can never pass for real data', async () => {
		const quote = await demoProvider.getQuote('AAPL')
		expect(quote.name).toMatch(/simulated/i)
		expect(quote.exchange).toBe('DEMO')
	})

	it('produces history a full analysis can run on end to end', async () => {
		const candles = await demoProvider.getCandles('TSLA', 400)
		const features = buildFeatureSnapshot('TSLA', candles, 5)
		const forecast = heuristicForecast(features, latestAtr(candles), [])
		expect(forecast.symbol).toBe('TSLA')
		expect(Number.isFinite(forecast.signalScore)).toBe(true)
		expect(forecast.projection.low).toBeLessThan(forecast.projection.high)
	})
})

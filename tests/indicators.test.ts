import { describe, expect, it } from 'vitest'
import {
	adx,
	atr,
	bollinger,
	ema,
	macd,
	maxDrawdownPct,
	obv,
	realizedVolatility,
	roc,
	rsi,
	slopePct,
	sma,
	stochasticK,
	trueRange,
} from '#/server/analysis/indicators'

const seq = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i))

describe('sma', () => {
	it('pads until the window is full, then averages it', () => {
		const out = sma([1, 2, 3, 4, 5], 3)
		expect(out.slice(0, 2)).toEqual([null, null])
		expect(out[2]).toBeCloseTo(2)
		expect(out[4]).toBeCloseTo(4)
	})

	it('is exactly the value for a constant series', () => {
		expect(
			sma(
				seq(30, () => 7),
				10
			).at(-1)
		).toBeCloseTo(7)
	})
})

describe('ema', () => {
	it('reacts to a step change faster than the SMA does', () => {
		// Flat at 100, then a jump to 120. Both averages lag, but the EMA weights
		// the new level more heavily, so it must sit above the SMA.
		const stepped = seq(60, (i) => (i < 40 ? 100 : 120))
		const e = ema(stepped, 10)[44] as number
		const s = sma(stepped, 10)[44] as number
		expect(e).toBeGreaterThan(s)
	})

	it('converges on the level of a constant series', () => {
		expect(
			ema(
				seq(60, () => 42),
				10
			).at(-1)
		).toBeCloseTo(42)
	})

	it('carries the same lag as the SMA on a pure linear ramp', () => {
		// Both settle to a lag of (period - 1) / 2 - a useful sanity check that the
		// seeding is right, since a bad seed shows up as a persistent offset.
		const ramp = seq(200, (i) => 100 + i)
		const e = ema(ramp, 10).at(-1) as number
		const s = sma(ramp, 10).at(-1) as number
		expect(e).toBeCloseTo(s, 4)
		expect(s).toBeCloseTo((ramp.at(-1) ?? 0) - 4.5)
	})
})

describe('rsi', () => {
	it('is 100 when every session is an up day', () => {
		expect(
			rsi(
				seq(40, (i) => 100 + i),
				14
			).at(-1)
		).toBeCloseTo(100)
	})

	it('is 0 when every session is a down day', () => {
		expect(
			rsi(
				seq(40, (i) => 200 - i),
				14
			).at(-1)
		).toBeCloseTo(0)
	})

	it('sits near 50 for a symmetric zig-zag', () => {
		const zig = seq(80, (i) => 100 + (i % 2 === 0 ? 1 : -1))
		const value = rsi(zig, 14).at(-1) as number
		expect(value).toBeGreaterThan(40)
		expect(value).toBeLessThan(60)
	})

	it('stays inside 0..100 on noisy data', () => {
		const noisy = seq(200, (i) => 100 + Math.sin(i / 3) * 8 + Math.cos(i / 11) * 4)
		for (const v of rsi(noisy, 14)) {
			if (v === null) continue
			expect(v).toBeGreaterThanOrEqual(0)
			expect(v).toBeLessThanOrEqual(100)
		}
	})
})

describe('macd', () => {
	it('is positive while price trends up and the histogram tracks macd minus signal', () => {
		const rising = seq(120, (i) => 50 + i * 0.7)
		const { macd: line, signal, histogram } = macd(rising)
		const last = line.length - 1
		expect(line[last]).toBeGreaterThan(0)
		expect(histogram[last]).toBeCloseTo((line[last] as number) - (signal[last] as number), 8)
	})

	it('returns a series of the same length as the input', () => {
		const closes = seq(60, (i) => 10 + i)
		const result = macd(closes)
		expect(result.macd).toHaveLength(60)
		expect(result.signal).toHaveLength(60)
		expect(result.histogram).toHaveLength(60)
	})
})

describe('trueRange / atr', () => {
	it('uses high-low for the first bar', () => {
		expect(trueRange([10], [8], [9])[0]).toBe(2)
	})

	it('accounts for a gap against the previous close', () => {
		const tr = trueRange([10, 20], [8, 19], [9, 19.5])
		expect(tr[1]).toBeCloseTo(11) // 20 - 9, the gap dominates the bar's own range
	})

	it('is constant for a constant-range series', () => {
		const highs = seq(40, () => 102)
		const lows = seq(40, () => 98)
		const closes = seq(40, () => 100)
		expect(atr(highs, lows, closes, 14).at(-1)).toBeCloseTo(4)
	})
})

describe('bollinger', () => {
	it('collapses to the mean when there is no variance', () => {
		const flat = seq(40, () => 100)
		const b = bollinger(flat, 20, 2)
		expect(b.upper.at(-1)).toBeCloseTo(100)
		expect(b.lower.at(-1)).toBeCloseTo(100)
		expect(b.bandwidth.at(-1)).toBeCloseTo(0)
	})

	it('puts %B above 1 when price breaks the upper band', () => {
		const base = seq(40, () => 100)
		base[39] = 140
		expect(bollinger(base, 20, 2).percentB.at(-1) as number).toBeGreaterThan(1)
	})
})

describe('stochasticK', () => {
	it('is 100 at the top of the window range and 0 at the bottom', () => {
		// A flat range so the window high and low are unambiguous.
		const highs = seq(20, () => 110)
		const lows = seq(20, () => 90)
		expect(
			stochasticK(
				highs,
				lows,
				seq(20, () => 110),
				14
			).at(-1)
		).toBeCloseTo(100)
		expect(
			stochasticK(
				highs,
				lows,
				seq(20, () => 90),
				14
			).at(-1)
		).toBeCloseTo(0)
		expect(
			stochasticK(
				highs,
				lows,
				seq(20, () => 100),
				14
			).at(-1)
		).toBeCloseTo(50)
	})

	it('compares the close against the whole lookback, not just the latest bar', () => {
		// Rising channel: today's close sits at today's low, but that low is still
		// well above the lowest low of the last 14 sessions.
		const highs = seq(20, (i) => 100 + i)
		const lows = seq(20, (i) => 90 + i)
		const value = stochasticK(highs, lows, lows, 14).at(-1) as number
		expect(value).toBeCloseTo((13 / 23) * 100, 4)
	})
})

describe('adx', () => {
	it('reads high on a clean trend and low on chop', () => {
		const n = 120
		const trendHighs = seq(n, (i) => 100 + i)
		const trendLows = seq(n, (i) => 99 + i)
		const trendCloses = seq(n, (i) => 99.5 + i)
		const trending = adx(trendHighs, trendLows, trendCloses, 14).at(-1) as number

		const chopHighs = seq(n, (i) => 101 + (i % 2))
		const chopLows = seq(n, (i) => 99 - (i % 2))
		const chopCloses = seq(n, (i) => 100 + (i % 2 === 0 ? 0.4 : -0.4))
		const choppy = adx(chopHighs, chopLows, chopCloses, 14).at(-1) as number

		expect(trending).toBeGreaterThan(choppy)
	})
})

describe('obv', () => {
	it('adds volume on up days and subtracts it on down days', () => {
		const out = obv([10, 11, 10, 12], [0, 100, 50, 30])
		expect(out).toEqual([0, 100, 50, 80])
	})
})

describe('roc', () => {
	it('reports the percentage change over the period', () => {
		expect(roc([100, 105, 110], 2).at(-1)).toBeCloseTo(10)
	})
})

describe('realizedVolatility', () => {
	it('is zero for a flat series', () => {
		expect(
			realizedVolatility(
				seq(40, () => 100),
				20
			)
		).toBe(0)
	})

	it('grows with the size of the moves', () => {
		const calm = seq(60, (i) => 100 * (1 + 0.001 * Math.sin(i)))
		const wild = seq(60, (i) => 100 * (1 + 0.05 * Math.sin(i)))
		expect(realizedVolatility(wild, 20)).toBeGreaterThan(realizedVolatility(calm, 20))
	})
})

describe('slopePct', () => {
	it('is positive for a rising series and negative for a falling one', () => {
		expect(
			slopePct(
				seq(20, (i) => 100 + i),
				20
			)
		).toBeGreaterThan(0)
		expect(
			slopePct(
				seq(20, (i) => 100 - i),
				20
			)
		).toBeLessThan(0)
	})

	it('is zero for a flat series', () => {
		expect(
			slopePct(
				seq(20, () => 100),
				20
			)
		).toBeCloseTo(0)
	})
})

describe('maxDrawdownPct', () => {
	it('measures peak to trough, not start to end', () => {
		// 100 -> 150 -> 75 -> 120: the worst decline is 50% from the 150 peak.
		expect(maxDrawdownPct([100, 150, 75, 120], 4)).toBeCloseTo(-50)
	})

	it('is zero for a monotonically rising series', () => {
		expect(
			maxDrawdownPct(
				seq(30, (i) => 100 + i),
				30
			)
		).toBeCloseTo(0)
	})
})

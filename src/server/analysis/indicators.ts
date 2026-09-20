/**
 * Pure technical-indicator math.
 *
 * Every function takes plain number arrays and returns arrays of the same
 * length, padded at the front with `null` where there is not yet enough data.
 * No I/O, no side effects - which makes the whole file trivially unit testable.
 *
 * Arithmetic that is not specific to markets (clamping, rounding, averages)
 * comes from @rtorcato/js-common rather than being reimplemented here.
 */

import { average, clamp, roundTo, sum } from '@rtorcato/js-common/numbers'

export type Series = Array<number | null>

const isNum = (v: number | null | undefined): v is number =>
	typeof v === 'number' && Number.isFinite(v)

/** Index into a plain number array, treating a hole as a hard bug. */
const at = (values: number[], i: number): number => {
	const v = values[i]
	if (v === undefined) {
		throw new RangeError(`Index ${i} is out of range for a series of ${values.length}`)
	}
	return v
}

export function pad(length: number): Series {
	return new Array(length).fill(null)
}

/** Simple moving average. */
export function sma(values: number[], period: number): Series {
	const out: Series = pad(values.length)
	if (period <= 0) return out
	let total = 0
	for (const [i, value] of values.entries()) {
		total += value
		if (i >= period) total -= at(values, i - period)
		if (i >= period - 1) out[i] = total / period
	}
	return out
}

/** Exponential moving average, seeded with the first `period` SMA. */
export function ema(values: number[], period: number): Series {
	const out: Series = pad(values.length)
	if (period <= 0 || values.length < period) return out
	const k = 2 / (period + 1)
	let prev = average(values.slice(0, period))
	out[period - 1] = prev
	for (let i = period; i < values.length; i++) {
		prev = at(values, i) * k + prev * (1 - k)
		out[i] = prev
	}
	return out
}

/** Wilder's smoothing (used by RSI, ATR and ADX). */
export function wilder(values: number[], period: number): Series {
	const out: Series = pad(values.length)
	if (values.length < period) return out
	let prev = average(values.slice(0, period))
	out[period - 1] = prev
	for (let i = period; i < values.length; i++) {
		prev = (prev * (period - 1) + at(values, i)) / period
		out[i] = prev
	}
	return out
}

/** Relative Strength Index, Wilder-smoothed. Range 0-100. */
export function rsi(closes: number[], period = 14): Series {
	const out: Series = pad(closes.length)
	if (closes.length <= period) return out

	const gains: number[] = [0]
	const losses: number[] = [0]
	for (let i = 1; i < closes.length; i++) {
		const diff = at(closes, i) - at(closes, i - 1)
		gains.push(Math.max(diff, 0))
		losses.push(Math.max(-diff, 0))
	}

	// Wilder seeds on the first `period` changes, i.e. indices 1..period.
	let avgGain = average(gains.slice(1, period + 1))
	let avgLoss = average(losses.slice(1, period + 1))
	const toRsi = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l))
	out[period] = toRsi(avgGain, avgLoss)

	for (let i = period + 1; i < closes.length; i++) {
		avgGain = (avgGain * (period - 1) + at(gains, i)) / period
		avgLoss = (avgLoss * (period - 1) + at(losses, i)) / period
		out[i] = toRsi(avgGain, avgLoss)
	}
	return out
}

export interface MacdResult {
	macd: Series
	signal: Series
	histogram: Series
}

/** Moving Average Convergence Divergence. */
export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): MacdResult {
	const fastEma = ema(closes, fast)
	const slowEma = ema(closes, slow)
	const macdLine: Series = closes.map((_, i) => {
		const f = fastEma[i]
		const s = slowEma[i]
		return isNum(f) && isNum(s) ? f - s : null
	})

	const firstIdx = macdLine.findIndex(isNum)
	const signal: Series = pad(closes.length)
	const histogram: Series = pad(closes.length)
	if (firstIdx !== -1) {
		const compact = macdLine.slice(firstIdx).filter(isNum)
		const sig = ema(compact, signalPeriod)
		for (const [i, signalValue] of sig.entries()) {
			const target = firstIdx + i
			const macdValue = macdLine[target]
			signal[target] = signalValue
			if (isNum(signalValue) && isNum(macdValue)) {
				histogram[target] = macdValue - signalValue
			}
		}
	}
	return { macd: macdLine, signal, histogram }
}

/** True Range for each bar (the first bar uses high-low). */
export function trueRange(highs: number[], lows: number[], closes: number[]): number[] {
	return highs.map((high, i) => {
		const low = at(lows, i)
		if (i === 0) return high - low
		const prevClose = at(closes, i - 1)
		return Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose))
	})
}

/** Average True Range. */
export function atr(highs: number[], lows: number[], closes: number[], period = 14): Series {
	return wilder(trueRange(highs, lows, closes), period)
}

export interface BollingerResult {
	middle: Series
	upper: Series
	lower: Series
	/** Where price sits in the band: 0 = lower band, 1 = upper band. */
	percentB: Series
	/** Band width as a percentage of the middle band. */
	bandwidth: Series
}

export function bollinger(closes: number[], period = 20, mult = 2): BollingerResult {
	const middle = sma(closes, period)
	const upper: Series = pad(closes.length)
	const lower: Series = pad(closes.length)
	const percentB: Series = pad(closes.length)
	const bandwidth: Series = pad(closes.length)

	for (let i = period - 1; i < closes.length; i++) {
		const mean = middle[i]
		if (!isNum(mean)) continue
		const window = closes.slice(i - period + 1, i + 1)
		const sd = Math.sqrt(sum(window.map((v) => (v - mean) ** 2)) / period)
		const up = mean + mult * sd
		const low = mean - mult * sd
		const close = at(closes, i)
		upper[i] = up
		lower[i] = low
		percentB[i] = up === low ? 0.5 : (close - low) / (up - low)
		bandwidth[i] = mean === 0 ? 0 : ((up - low) / mean) * 100
	}
	return { middle, upper, lower, percentB, bandwidth }
}

/** Fast stochastic %K. Range 0-100. */
export function stochasticK(
	highs: number[],
	lows: number[],
	closes: number[],
	period = 14
): Series {
	const out: Series = pad(closes.length)
	for (let i = period - 1; i < closes.length; i++) {
		const hh = Math.max(...highs.slice(i - period + 1, i + 1))
		const ll = Math.min(...lows.slice(i - period + 1, i + 1))
		out[i] = hh === ll ? 50 : ((at(closes, i) - ll) / (hh - ll)) * 100
	}
	return out
}

/** Average Directional Index - trend strength, not direction. Range 0-100. */
export function adx(highs: number[], lows: number[], closes: number[], period = 14): Series {
	const n = closes.length
	const out: Series = pad(n)
	if (n < period * 2) return out

	const tr = trueRange(highs, lows, closes)
	const plusDm: number[] = [0]
	const minusDm: number[] = [0]
	for (let i = 1; i < n; i++) {
		const up = at(highs, i) - at(highs, i - 1)
		const down = at(lows, i - 1) - at(lows, i)
		plusDm.push(up > down && up > 0 ? up : 0)
		minusDm.push(down > up && down > 0 ? down : 0)
	}

	const smTr = wilder(tr, period)
	const smPlus = wilder(plusDm, period)
	const smMinus = wilder(minusDm, period)

	const dx: number[] = []
	const dxIndex: number[] = []
	for (let i = 0; i < n; i++) {
		const trueRangeSum = smTr[i]
		const plus = smPlus[i]
		const minus = smMinus[i]
		if (!isNum(trueRangeSum) || trueRangeSum === 0 || !isNum(plus) || !isNum(minus)) {
			continue
		}
		const plusDi = (plus / trueRangeSum) * 100
		const minusDi = (minus / trueRangeSum) * 100
		const total = plusDi + minusDi
		dx.push(total === 0 ? 0 : (Math.abs(plusDi - minusDi) / total) * 100)
		dxIndex.push(i)
	}

	for (const [i, smoothed] of wilder(dx, period).entries()) {
		const target = dxIndex[i]
		if (isNum(smoothed) && target !== undefined) out[target] = smoothed
	}
	return out
}

/** On-Balance Volume. */
export function obv(closes: number[], volumes: number[]): number[] {
	const out: number[] = [0]
	for (let i = 1; i < closes.length; i++) {
		const close = at(closes, i)
		const prev = at(closes, i - 1)
		const dir = close > prev ? 1 : close < prev ? -1 : 0
		out.push(at(out, i - 1) + dir * (volumes[i] ?? 0))
	}
	return out
}

/** Rate of change over `period` bars, as a percentage. */
export function roc(values: number[], period: number): Series {
	const out: Series = pad(values.length)
	for (let i = period; i < values.length; i++) {
		const base = at(values, i - period)
		if (base !== 0) out[i] = ((at(values, i) - base) / base) * 100
	}
	return out
}

/** Annualised realised volatility (%) from daily log returns. */
export function realizedVolatility(closes: number[], period = 20): number {
	if (closes.length < period + 1) return 0
	const slice = closes.slice(-(period + 1))
	const returns: number[] = []
	for (let i = 1; i < slice.length; i++) {
		const prev = at(slice, i - 1)
		if (prev > 0) returns.push(Math.log(at(slice, i) / prev))
	}
	if (returns.length < 2) return 0
	const mean = average(returns)
	const variance = sum(returns.map((r) => (r - mean) ** 2)) / (returns.length - 1)
	return Math.sqrt(variance) * Math.sqrt(252) * 100
}

/** Least-squares slope of the last `period` values, as % of the mean. */
export function slopePct(values: number[], period: number): number {
	if (values.length < period) return 0
	const y = values.slice(-period)
	const n = y.length
	const meanX = (n - 1) / 2
	const meanY = average(y)
	let numerator = 0
	let denominator = 0
	for (const [i, value] of y.entries()) {
		numerator += (i - meanX) * (value - meanY)
		denominator += (i - meanX) ** 2
	}
	if (denominator === 0 || meanY === 0) return 0
	return (numerator / denominator / meanY) * 100
}

/** Largest peak-to-trough decline (%) over the final `period` bars. */
export function maxDrawdownPct(closes: number[], period: number): number {
	let peak = Number.NEGATIVE_INFINITY
	let worst = 0
	for (const close of closes.slice(-period)) {
		if (close > peak) peak = close
		if (peak > 0) worst = Math.min(worst, ((close - peak) / peak) * 100)
	}
	return worst
}

export function lastNumber(series: Series, fallback = 0): number {
	return lastOrNull(series) ?? fallback
}

export function lastOrNull(series: Series): number | null {
	for (let i = series.length - 1; i >= 0; i--) {
		const value = series[i]
		if (isNum(value)) return value
	}
	return null
}

export { clamp, roundTo as round }

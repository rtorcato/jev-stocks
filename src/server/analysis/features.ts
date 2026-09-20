/**
 * Turns raw OHLCV history into (a) the indicator series the chart draws and
 * (b) a compact JSON snapshot handed to Jev as `state`.
 *
 * The snapshot is deliberately small - a few hundred tokens - because Jev
 * shares one ~32k budget between the state and every question asked about it,
 * and because a tight, numeric state produces better calibrated answers than a
 * wall of raw bars.
 */

import { getIsoWeekInfo } from '@rtorcato/js-common/datetime'
import { roundTo } from '@rtorcato/js-common/numbers'
import type { Candle, FeatureSnapshot, IndicatorSeries } from '#/lib/types'
import {
	adx,
	atr,
	bollinger,
	lastNumber,
	lastOrNull,
	macd,
	maxDrawdownPct,
	obv,
	realizedVolatility,
	roc,
	rsi,
	slopePct,
	sma,
	stochasticK,
} from './indicators'

const pctChange = (from: number, to: number): number =>
	from === 0 ? 0 : ((to - from) / from) * 100

function changeOver(closes: number[], bars: number): number {
	const latest = closes.at(-1)
	const earlier = closes.at(-1 - bars)
	if (latest === undefined || earlier === undefined) return 0
	return pctChange(earlier, latest)
}

function countStreak(closes: number[], direction: 1 | -1): number {
	let streak = 0
	for (let i = closes.length - 1; i > 0; i--) {
		const close = closes[i]
		const prev = closes[i - 1]
		if (close === undefined || prev === undefined) break
		const isUp = close > prev
		const isDown = close < prev
		if ((direction === 1 && isUp) || (direction === -1 && isDown)) streak++
		else break
	}
	return streak
}

export function buildIndicatorSeries(candles: Candle[]): IndicatorSeries {
	const closes = candles.map((c) => c.close)
	const band = bollinger(closes, 20, 2)
	const m = macd(closes)
	return {
		date: candles.map((c) => c.date),
		close: closes,
		sma20: sma(closes, 20),
		sma50: sma(closes, 50),
		sma200: sma(closes, 200),
		bollingerUpper: band.upper,
		bollingerLower: band.lower,
		rsi14: rsi(closes, 14),
		macd: m.macd,
		macdSignal: m.signal,
		macdHistogram: m.histogram,
		volume: candles.map((c) => c.volume),
	}
}

export function buildFeatureSnapshot(
	symbol: string,
	candles: Candle[],
	horizonDays: number
): FeatureSnapshot {
	if (candles.length < 30) {
		throw new Error(
			`Not enough price history for ${symbol}: ${candles.length} bars (need at least 30).`
		)
	}

	const closes = candles.map((c) => c.close)
	const highs = candles.map((c) => c.high)
	const lows = candles.map((c) => c.low)
	const volumes = candles.map((c) => c.volume)

	const latest = candles.at(-1)
	const prev = candles.at(-2)
	const last = closes.at(-1)
	// The length check above guarantees both, but the types do not carry it.
	if (latest === undefined || last === undefined) {
		throw new Error(`No usable bars for ${symbol}.`)
	}

	const sma20 = lastNumber(sma(closes, 20), last)
	const sma50 = lastNumber(sma(closes, 50), last)
	const sma200 = lastOrNull(sma(closes, 200))

	const window52w = closes.slice(-252)
	const high52w = Math.max(...window52w)
	const low52w = Math.min(...window52w)

	const m = macd(closes)
	const band = bollinger(closes, 20, 2)
	const atrAbs = lastNumber(atr(highs, lows, closes, 14), last * 0.02)

	const recent20 = volumes.slice(-20)
	const avgVolume20 =
		recent20.length === 0 ? 0 : recent20.reduce((a, b) => a + b, 0) / recent20.length

	const obvSeries = obv(closes, volumes)
	const obvSlope = slopePct(obvSeries, Math.min(20, obvSeries.length))
	const obvTrend: 'rising' | 'flat' | 'falling' =
		obvSlope > 0.5 ? 'rising' : obvSlope < -0.5 ? 'falling' : 'flat'

	const last20 = candles.slice(-20)
	const upVolume = last20.reduce((acc, candle, i, arr) => {
		const previous = arr[i - 1]
		return previous && candle.close > previous.close ? acc + candle.volume : acc
	}, 0)
	const totalVolume = last20.reduce((acc, c) => acc + c.volume, 0)

	const peak60 = Math.max(...closes.slice(-60))
	const realizedVol20 = realizedVolatility(closes, 20)
	const realizedVol60 = realizedVolatility(closes, 60)

	return {
		symbol,
		asOf: latest.date,
		horizonDays,
		price: {
			last: roundTo(last, 4),
			changePct1d: roundTo(changeOver(closes, 1), 2),
			changePct5d: roundTo(changeOver(closes, 5), 2),
			changePct20d: roundTo(changeOver(closes, 20), 2),
			changePct60d: roundTo(changeOver(closes, 60), 2),
			changePct120d: roundTo(changeOver(closes, 120), 2),
		},
		range: {
			high52w: roundTo(high52w, 4),
			low52w: roundTo(low52w, 4),
			percentileIn52wRange:
				high52w === low52w ? 0.5 : roundTo((last - low52w) / (high52w - low52w), 3),
			distanceFromHighPct: roundTo(pctChange(high52w, last), 2),
			distanceFromLowPct: roundTo(pctChange(low52w, last), 2),
		},
		trend: {
			sma20: roundTo(sma20, 4),
			sma50: roundTo(sma50, 4),
			sma200: sma200 === null ? null : roundTo(sma200, 4),
			priceVsSma20Pct: roundTo(pctChange(sma20, last), 2),
			priceVsSma50Pct: roundTo(pctChange(sma50, last), 2),
			priceVsSma200Pct: sma200 === null ? null : roundTo(pctChange(sma200, last), 2),
			sma20VsSma50Pct: roundTo(pctChange(sma50, sma20), 2),
			goldenCross: sma200 === null ? null : sma50 > sma200,
			adx14: roundTo(lastNumber(adx(highs, lows, closes, 14), 0), 1),
			slope20Pct: roundTo(slopePct(closes, 20), 3),
		},
		momentum: {
			rsi14: roundTo(lastNumber(rsi(closes, 14), 50), 1),
			macd: roundTo(lastNumber(m.macd, 0), 4),
			macdSignal: roundTo(lastNumber(m.signal, 0), 4),
			macdHistogram: roundTo(lastNumber(m.histogram, 0), 4),
			stochasticK14: roundTo(lastNumber(stochasticK(highs, lows, closes, 14), 50), 1),
			roc10Pct: roundTo(lastNumber(roc(closes, 10), 0), 2),
			consecutiveUpDays: countStreak(closes, 1),
			consecutiveDownDays: countStreak(closes, -1),
		},
		volatility: {
			atr14Pct: roundTo(last === 0 ? 0 : (atrAbs / last) * 100, 2),
			bollingerPercentB: roundTo(lastNumber(band.percentB, 0.5), 3),
			bollingerBandwidthPct: roundTo(lastNumber(band.bandwidth, 0), 2),
			realizedVol20AnnualizedPct: roundTo(realizedVol20, 1),
			volRatio20vs60: roundTo(realizedVol60 === 0 ? 1 : realizedVol20 / realizedVol60, 2),
		},
		volume: {
			last: latest.volume,
			average20: Math.round(avgVolume20),
			ratioToAverage: roundTo(avgVolume20 === 0 ? 1 : latest.volume / avgVolume20, 2),
			onBalanceVolumeSlope20: obvTrend,
			upDayVolumeShare20: roundTo(totalVolume === 0 ? 0.5 : upVolume / totalVolume, 3),
		},
		drawdown: {
			fromPeak60dPct: roundTo(pctChange(peak60, last), 2),
			maxDrawdown120dPct: roundTo(maxDrawdownPct(closes, 120), 2),
		},
		gaps: {
			unfilledGapUp: !!prev && latest.low > prev.high,
			unfilledGapDown: !!prev && latest.high < prev.low,
		},
		recentBars: last20.map((c) => ({
			d: c.date,
			o: roundTo(c.open, 2),
			h: roundTo(c.high, 2),
			l: roundTo(c.low, 2),
			c: roundTo(c.close, 2),
			v: c.volume,
		})),
		weeklyCloses: weeklyCloses(candles, 26).map((v) => roundTo(v, 2)),
	}
}

/** Last close of each of the final `count` ISO weeks. */
function weeklyCloses(candles: Candle[], count: number): number[] {
	const byWeek = new Map<string, number>()
	for (const candle of candles) {
		const { year, week } = getIsoWeekInfo(new Date(`${candle.date}T00:00:00Z`))
		byWeek.set(`${year}-${String(week).padStart(2, '0')}`, candle.close)
	}
	return [...byWeek.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.slice(-count)
		.map(([, close]) => close)
}

/** The absolute ATR value, used to size projections. */
export function latestAtr(candles: Candle[]): number {
	const closes = candles.map((c) => c.close)
	const fallback = (closes.at(-1) ?? 0) * 0.02
	return lastNumber(
		atr(
			candles.map((c) => c.high),
			candles.map((c) => c.low),
			closes,
			14
		),
		fallback
	)
}

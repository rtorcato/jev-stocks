import { formatPrice, formatPriceCompact } from '@rtorcato/js-common/currency'
import type { SignalLabel } from './types'

export const fmtPrice = (v: number, currency = 'USD'): string => formatPrice(v, currency)

/** Compact currency, for axis ticks and dense tables. */
export const fmtPriceCompact = (v: number, currency = 'USD'): string =>
	formatPriceCompact(v, currency)

export const fmtNumber = (v: number, dp = 2): string =>
	new Intl.NumberFormat('en-US', {
		minimumFractionDigits: dp,
		maximumFractionDigits: dp,
	}).format(v)

export const fmtPct = (v: number, dp = 2): string => `${v >= 0 ? '+' : ''}${fmtNumber(v, dp)}%`

export const fmtProbability = (v: number): string => `${Math.round(v * 100)}%`

export const fmtCompact = (v: number): string =>
	new Intl.NumberFormat('en-US', {
		notation: 'compact',
		maximumFractionDigits: 1,
	}).format(v)

export const fmtDate = (iso: string): string =>
	new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC',
	})

export const fmtShortDate = (iso: string): string =>
	new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC',
	})

/** Direction class for a signed number. Never colour alone - always paired with a sign. */
export const directionClass = (v: number): string =>
	v > 0 ? 'text-bull' : v < 0 ? 'text-bear' : 'text-muted-foreground'

export const SIGNAL_LABELS: Record<SignalLabel, string> = {
	strong_buy: 'Strong bullish tilt',
	buy: 'Bullish tilt',
	neutral: 'No clear edge',
	sell: 'Bearish tilt',
	strong_sell: 'Strong bearish tilt',
}

export const SIGNAL_SHORT: Record<SignalLabel, string> = {
	strong_buy: 'Strong bull',
	buy: 'Bull',
	neutral: 'Neutral',
	sell: 'Bear',
	strong_sell: 'Strong bear',
}

export const REGIME_LABELS: Record<string, string> = {
	strong_uptrend: 'Strong uptrend',
	weak_uptrend: 'Weak uptrend',
	range_bound: 'Range bound',
	weak_downtrend: 'Weak downtrend',
	strong_downtrend: 'Strong downtrend',
	volatile_whipsaw: 'Volatile whipsaw',
	continuation: 'Continuation',
	stall: 'Stall / consolidation',
	mean_reversion: 'Mean reversion',
	sharp_reversal: 'Sharp reversal',
	breakout: 'Breakout',
}

export const humanLabel = (key: string): string =>
	REGIME_LABELS[key] ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

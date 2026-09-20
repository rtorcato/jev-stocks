/**
 * Deterministic findings.
 *
 * These are plain arithmetic - no model involved - and they are labelled as
 * such in the UI. They exist because a golden cross either happened or it did
 * not, and asking a model to confirm arithmetic is both slower and worse.
 * Jev's job is judgement; this file's job is facts.
 */

import type { DimensionId, FeatureSnapshot, Finding, Stance } from '#/lib/types'
import { severityLevel } from './policy'

interface RuleSpec {
	id: string
	dimension: DimensionId
	when: (f: FeatureSnapshot) => boolean
	title: (f: FeatureSnapshot) => string
	mechanism: string
	stance: Stance
	/** 0..3 */
	severity: (f: FeatureSnapshot) => number
	evidence: (f: FeatureSnapshot) => Array<{ label: string; value: string }>
}

const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`

const RULES: RuleSpec[] = [
	{
		id: 'golden-cross',
		dimension: 'trend',
		when: (f) => f.trend.goldenCross === true && Math.abs(f.trend.sma20VsSma50Pct) < 12,
		title: () => '50-day average is above the 200-day average',
		mechanism: 'golden_cross',
		stance: 'bullish',
		severity: () => 1.5,
		evidence: (f) => [
			{ label: '50-day average', value: f.trend.sma50.toFixed(2) },
			{ label: '200-day average', value: f.trend.sma200?.toFixed(2) ?? 'n/a' },
		],
	},
	{
		id: 'death-cross',
		dimension: 'trend',
		when: (f) => f.trend.goldenCross === false,
		title: () => '50-day average is below the 200-day average',
		mechanism: 'death_cross',
		stance: 'bearish',
		severity: () => 1.5,
		evidence: (f) => [
			{ label: '50-day average', value: f.trend.sma50.toFixed(2) },
			{ label: '200-day average', value: f.trend.sma200?.toFixed(2) ?? 'n/a' },
		],
	},
	{
		id: 'below-200',
		dimension: 'trend',
		when: (f) => f.trend.priceVsSma200Pct !== null && f.trend.priceVsSma200Pct < -2,
		title: () => 'Trading below its 200-day average',
		mechanism: 'long_term_downtrend',
		stance: 'bearish',
		severity: (f) => (Math.abs(f.trend.priceVsSma200Pct ?? 0) > 15 ? 2.5 : 1.8),
		evidence: (f) => [
			{
				label: 'Price vs 200-day avg',
				value: pct(f.trend.priceVsSma200Pct ?? 0),
			},
		],
	},
	{
		id: 'rsi-overbought',
		dimension: 'momentum',
		when: (f) => f.momentum.rsi14 >= 70,
		title: (f) => `RSI at ${f.momentum.rsi14.toFixed(0)} - overbought`,
		mechanism: 'overbought',
		stance: 'bearish',
		severity: (f) => (f.momentum.rsi14 >= 80 ? 2.6 : 1.9),
		evidence: (f) => [{ label: 'RSI (14)', value: f.momentum.rsi14.toFixed(1) }],
	},
	{
		id: 'rsi-oversold',
		dimension: 'momentum',
		when: (f) => f.momentum.rsi14 <= 30,
		title: (f) => `RSI at ${f.momentum.rsi14.toFixed(0)} - oversold`,
		mechanism: 'oversold',
		stance: 'bullish',
		severity: (f) => (f.momentum.rsi14 <= 20 ? 2.6 : 1.9),
		evidence: (f) => [{ label: 'RSI (14)', value: f.momentum.rsi14.toFixed(1) }],
	},
	{
		id: 'macd-bullish',
		dimension: 'momentum',
		when: (f) => f.momentum.macd > f.momentum.macdSignal && f.momentum.macdHistogram > 0,
		title: () => 'MACD is above its signal line',
		mechanism: 'macd_bullish',
		stance: 'bullish',
		severity: () => 1.3,
		evidence: (f) => [
			{ label: 'MACD', value: f.momentum.macd.toFixed(4) },
			{ label: 'Signal', value: f.momentum.macdSignal.toFixed(4) },
		],
	},
	{
		id: 'macd-bearish',
		dimension: 'momentum',
		when: (f) => f.momentum.macd < f.momentum.macdSignal && f.momentum.macdHistogram < 0,
		title: () => 'MACD is below its signal line',
		mechanism: 'macd_bearish',
		stance: 'bearish',
		severity: () => 1.3,
		evidence: (f) => [
			{ label: 'MACD', value: f.momentum.macd.toFixed(4) },
			{ label: 'Signal', value: f.momentum.macdSignal.toFixed(4) },
		],
	},
	{
		id: 'extended-streak',
		dimension: 'momentum',
		when: (f) => f.momentum.consecutiveUpDays >= 5 || f.momentum.consecutiveDownDays >= 5,
		title: (f) =>
			f.momentum.consecutiveUpDays >= 5
				? `${f.momentum.consecutiveUpDays} consecutive up days`
				: `${f.momentum.consecutiveDownDays} consecutive down days`,
		mechanism: 'extended_streak',
		stance: 'neutral',
		severity: () => 1.6,
		evidence: (f) => [
			{
				label: 'Streak',
				value:
					f.momentum.consecutiveUpDays >= 5
						? `${f.momentum.consecutiveUpDays} up`
						: `${f.momentum.consecutiveDownDays} down`,
			},
		],
	},
	{
		id: 'squeeze',
		dimension: 'volatility',
		when: (f) => f.volatility.bollingerBandwidthPct > 0 && f.volatility.bollingerBandwidthPct < 6,
		title: () => 'Bollinger bands are compressed - a volatility squeeze',
		mechanism: 'compression_squeeze',
		stance: 'neutral',
		severity: () => 2.2,
		evidence: (f) => [
			{
				label: 'Band width',
				value: `${f.volatility.bollingerBandwidthPct.toFixed(2)}%`,
			},
			{
				label: '20d vs 60d volatility',
				value: `${f.volatility.volRatio20vs60.toFixed(2)}x`,
			},
		],
	},
	{
		id: 'vol-expansion',
		dimension: 'volatility',
		when: (f) => f.volatility.volRatio20vs60 >= 1.5,
		title: (f) => `Volatility is ${f.volatility.volRatio20vs60.toFixed(1)}x its 60-day level`,
		mechanism: 'expansion',
		stance: 'neutral',
		severity: (f) => (f.volatility.volRatio20vs60 >= 2 ? 2.7 : 2.0),
		evidence: (f) => [
			{
				label: '20d vs 60d volatility',
				value: `${f.volatility.volRatio20vs60.toFixed(2)}x`,
			},
			{
				label: 'ATR (14)',
				value: `${f.volatility.atr14Pct.toFixed(2)}% of price`,
			},
		],
	},
	{
		id: 'deep-drawdown',
		dimension: 'volatility',
		when: (f) => f.drawdown.fromPeak60dPct <= -15,
		title: (f) => `Down ${Math.abs(f.drawdown.fromPeak60dPct).toFixed(1)}% from its 60-day peak`,
		mechanism: 'drawdown',
		stance: 'bearish',
		severity: (f) => (f.drawdown.fromPeak60dPct <= -25 ? 2.8 : 2.0),
		evidence: (f) => [
			{ label: 'From 60-day peak', value: pct(f.drawdown.fromPeak60dPct) },
			{
				label: 'Max 120-day drawdown',
				value: pct(f.drawdown.maxDrawdown120dPct),
			},
		],
	},
	{
		id: 'volume-spike',
		dimension: 'participation',
		when: (f) => f.volume.ratioToAverage >= 2,
		title: (f) => `Volume at ${f.volume.ratioToAverage.toFixed(1)}x its 20-day average`,
		mechanism: 'volume_spike',
		stance: 'neutral',
		severity: (f) => (f.volume.ratioToAverage >= 3 ? 2.6 : 2.0),
		evidence: (f) => [
			{ label: 'Latest volume', value: f.volume.last.toLocaleString('en-US') },
			{
				label: '20-day average',
				value: f.volume.average20.toLocaleString('en-US'),
			},
		],
	},
	{
		id: 'volume-dry-up',
		dimension: 'participation',
		when: (f) => f.volume.ratioToAverage <= 0.5,
		title: () => 'Volume has dried up',
		mechanism: 'apathy',
		stance: 'neutral',
		severity: () => 1.4,
		evidence: (f) => [
			{
				label: 'Volume vs average',
				value: `${f.volume.ratioToAverage.toFixed(2)}x`,
			},
		],
	},
	{
		id: 'at-52w-high',
		dimension: 'structure',
		when: (f) => f.range.percentileIn52wRange >= 0.97,
		title: () => 'At the top of its 52-week range',
		mechanism: 'at_52w_high',
		stance: 'bullish',
		severity: () => 2.2,
		evidence: (f) => [
			{ label: '52-week high', value: f.range.high52w.toFixed(2) },
			{ label: 'Distance from high', value: pct(f.range.distanceFromHighPct) },
		],
	},
	{
		id: 'at-52w-low',
		dimension: 'structure',
		when: (f) => f.range.percentileIn52wRange <= 0.03,
		title: () => 'At the bottom of its 52-week range',
		mechanism: 'at_52w_low',
		stance: 'bearish',
		severity: () => 2.4,
		evidence: (f) => [
			{ label: '52-week low', value: f.range.low52w.toFixed(2) },
			{ label: 'Distance from low', value: pct(f.range.distanceFromLowPct) },
		],
	},
	{
		id: 'unfilled-gap',
		dimension: 'structure',
		when: (f) => f.gaps.unfilledGapUp || f.gaps.unfilledGapDown,
		title: (f) => (f.gaps.unfilledGapUp ? 'Unfilled gap up' : 'Unfilled gap down'),
		mechanism: 'gap',
		stance: 'neutral',
		severity: () => 1.7,
		evidence: (f) => [
			{ label: 'Direction', value: f.gaps.unfilledGapUp ? 'up' : 'down' },
			{
				label: 'Latest bar',
				value: f.recentBars[f.recentBars.length - 1]?.d ?? '',
			},
		],
	},
]

export function runRules(features: FeatureSnapshot): Finding[] {
	const findings: Finding[] = []
	for (const rule of RULES) {
		if (!rule.when(features)) continue
		const severity = rule.severity(features)
		findings.push({
			id: `rule:${rule.id}`,
			dimension: rule.dimension,
			source: 'rule',
			title: rule.title(features),
			mechanism: rule.mechanism,
			mechanismConfidence: 1,
			stance: rule.stance,
			stanceConfidence: 1,
			severity,
			severityMax: 3,
			severityConfidence: 1,
			reliability: 1,
			level: severityLevel(severity, 3),
			evidence: rule.evidence(features),
		})
	}
	return findings
}

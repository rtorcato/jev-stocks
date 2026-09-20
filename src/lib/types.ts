/** Shared domain types. Safe to import from both client and server code. */

export interface Candle {
	/** ISO date, YYYY-MM-DD */
	date: string
	open: number
	high: number
	low: number
	close: number
	volume: number
}

export interface QuoteSnapshot {
	symbol: string
	name: string
	currency: string
	exchange: string
	price: number
	previousClose: number
	change: number
	changePercent: number
	dayHigh: number | null
	dayLow: number | null
	marketState: string | null
}

export interface SearchHit {
	symbol: string
	name: string
	exchange: string
	type: string
}

export const PROVIDER_IDS = ['yahoo', 'alphavantage', 'finnhub'] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]

export const PROVIDER_LABELS: Record<ProviderId, string> = {
	yahoo: 'Yahoo Finance',
	alphavantage: 'Alpha Vantage',
	finnhub: 'Finnhub',
}

export const HORIZONS = [1, 5, 20] as const
export type Horizon = (typeof HORIZONS)[number]

export const HORIZON_LABELS: Record<Horizon, string> = {
	1: 'Next session',
	5: 'One week (5 sessions)',
	20: 'One month (20 sessions)',
}

/** Preferences the user can change from the UI. Never secret; persisted to disk. */
export interface StoredPreferences {
	provider: ProviderId
	defaultHorizon: Horizon
	jevEnabled: boolean
	/** Force deterministic simulated data - useful offline or behind a firewall. */
	offlineDemo: boolean
}

/**
 * Everything the server needs to answer a request: the stored preferences plus
 * the secrets, which come from the environment and are never written to disk.
 */
export interface AppSettings extends StoredPreferences {
	alphaVantageKey: string
	finnhubKey: string
	typesafeKey: string
}

/**
 * What the browser is allowed to see: the preferences, plus presence flags for
 * each secret. The secrets themselves never cross the wire.
 */
export interface PublicSettings extends StoredPreferences {
	hasAlphaVantageKey: boolean
	hasFinnhubKey: boolean
	hasTypesafeKey: boolean
}

// ---------------------------------------------------------------------------
// Technical feature snapshot handed to Jev as `state`
// ---------------------------------------------------------------------------

export interface FeatureSnapshot {
	symbol: string
	asOf: string
	horizonDays: number
	price: {
		last: number
		changePct1d: number
		changePct5d: number
		changePct20d: number
		changePct60d: number
		changePct120d: number
	}
	range: {
		high52w: number
		low52w: number
		percentileIn52wRange: number
		distanceFromHighPct: number
		distanceFromLowPct: number
	}
	trend: {
		sma20: number
		sma50: number
		sma200: number | null
		priceVsSma20Pct: number
		priceVsSma50Pct: number
		priceVsSma200Pct: number | null
		sma20VsSma50Pct: number
		goldenCross: boolean | null
		adx14: number
		slope20Pct: number
	}
	momentum: {
		rsi14: number
		macd: number
		macdSignal: number
		macdHistogram: number
		stochasticK14: number
		roc10Pct: number
		consecutiveUpDays: number
		consecutiveDownDays: number
	}
	volatility: {
		atr14Pct: number
		bollingerPercentB: number
		bollingerBandwidthPct: number
		realizedVol20AnnualizedPct: number
		volRatio20vs60: number
	}
	volume: {
		last: number
		average20: number
		ratioToAverage: number
		onBalanceVolumeSlope20: 'rising' | 'flat' | 'falling'
		upDayVolumeShare20: number
	}
	drawdown: {
		fromPeak60dPct: number
		maxDrawdown120dPct: number
	}
	gaps: {
		unfilledGapUp: boolean
		unfilledGapDown: boolean
	}
	/** Last 20 daily bars, rounded, so Jev can read the raw shape too. */
	recentBars: Array<{
		d: string
		o: number
		h: number
		l: number
		c: number
		v: number
	}>
	/** Last 26 weekly closes for longer-range context. */
	weeklyCloses: number[]
}

// ---------------------------------------------------------------------------
// Forecast
// ---------------------------------------------------------------------------

export interface ScoreAnswer {
	score: number
	max: number
	confidence: number
	legend: Record<string, string>
}

export interface ChoiceAnswer {
	choice: string
	confidence: number
	probabilities: Record<string, number>
}

export type SignalLabel = 'strong_buy' | 'buy' | 'neutral' | 'sell' | 'strong_sell'

export interface Forecast {
	symbol: string
	asOf: string
	horizonDays: number
	engine: 'jev' | 'heuristic'
	model: string | null
	/** Probability the close `horizonDays` sessions out is above today's close. */
	upProbability: number
	/** Probability the move exceeds one ATR in either direction. */
	bigMoveProbability: number
	/** Probability that recent volume confirms the price move. */
	volumeConfirmsProbability: number
	regime: ChoiceAnswer
	resolution: ChoiceAnswer
	conviction: ScoreAnswer
	drawdownRisk: ScoreAnswer
	trendQuality: ScoreAnswer
	overextension: ScoreAnswer
	/** -100 (max bearish) .. +100 (max bullish) */
	signalScore: number
	signal: SignalLabel
	expectedMovePct: number
	projection: { low: number; base: number; high: number }
	usage: { inputTokens: number; outputTokens: number } | null
	latencyMs: number
	notes: string[]
}

export interface SymbolAnalysis {
	quote: QuoteSnapshot
	candles: Candle[]
	features: FeatureSnapshot
	indicatorSeries: IndicatorSeries
}

export interface IndicatorSeries {
	date: string[]
	close: number[]
	sma20: Array<number | null>
	sma50: Array<number | null>
	sma200: Array<number | null>
	bollingerUpper: Array<number | null>
	bollingerLower: Array<number | null>
	rsi14: Array<number | null>
	macd: Array<number | null>
	macdSignal: Array<number | null>
	macdHistogram: Array<number | null>
	volume: number[]
}

// ---------------------------------------------------------------------------
// Staged review: triage -> per-dimension deep pass -> verdict
// ---------------------------------------------------------------------------

export const DIMENSIONS = ['trend', 'momentum', 'volatility', 'participation', 'structure'] as const
export type DimensionId = (typeof DIMENSIONS)[number]

export const DIMENSION_LABELS: Record<DimensionId, string> = {
	trend: 'Trend',
	momentum: 'Momentum',
	volatility: 'Volatility & risk',
	participation: 'Participation',
	structure: 'Market structure',
}

export const DIMENSION_BLURBS: Record<DimensionId, string> = {
	trend: 'Moving-average structure, slope and trend strength',
	momentum: 'Rate of change, RSI, MACD and streaks',
	volatility: 'Range expansion, ATR, drawdown and gap risk',
	participation: 'Volume behaviour and accumulation vs distribution',
	structure: 'Position in the 52-week range, support and resistance',
}

export type Stance = 'bullish' | 'bearish' | 'neutral'
export type FindingLevel = 'info' | 'notable' | 'warning' | 'critical'

export interface Evidence {
	label: string
	value: string
}

export interface Finding {
	id: string
	dimension: DimensionId
	/** 'jev' - a model judgement. 'rule' - a deterministic check computed locally. */
	source: 'jev' | 'rule'
	title: string
	mechanism: string
	mechanismConfidence: number
	stance: Stance
	stanceConfidence: number
	/** 0..severityMax, from an ordered rubric. */
	severity: number
	severityMax: number
	severityConfidence: number
	/** Probability this reading is trustworthy on this particular chart. */
	reliability: number
	level: FindingLevel
	evidence: Evidence[]
}

export interface DimensionReport {
	dimension: DimensionId
	label: string
	/** Triage probability that this dimension carries real information right now. */
	informative: number
	examined: boolean
	skippedReason: string | null
	stance: Stance
	findings: Finding[]
}

export interface TriageResult {
	regime: ChoiceAnswer
	tradeable: number
	opportunity: ScoreAnswer
	informative: Record<DimensionId, number>
}

export interface ReviewUsage {
	inputTokens: number
	outputTokens: number
	calls: number
	/** Input-token cost at the published Jev rate. */
	estimatedCostUsd: number
}

export interface ReviewOutcome {
	resolvedAt: string
	targetDate: string
	priceAtResolution: number
	realizedChangePct: number
	directionCorrect: boolean
	/** Brier score for the up-probability, 0 (perfect) to 1 (worst). */
	brier: number
}

export interface StockReview {
	id: string
	symbol: string
	asOf: string
	createdAt: string
	horizonDays: number
	engine: 'jev' | 'heuristic'
	model: string | null
	priceAtReview: number
	provider: string
	triage: TriageResult
	dimensions: DimensionReport[]
	forecast: Forecast
	usage: ReviewUsage | null
	latencyMs: number
	notes: string[]
	outcome: ReviewOutcome | null
}

export interface CalibrationSummary {
	totalReviews: number
	resolved: number
	pending: number
	directionalAccuracy: number | null
	brierScore: number | null
	/** Brier for a naive always-50% forecaster, for comparison. */
	baselineBrier: number
	buckets: Array<{
		label: string
		lower: number
		upper: number
		count: number
		predicted: number
		actual: number | null
	}>
}

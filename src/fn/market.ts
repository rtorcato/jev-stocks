import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type {
	Candle,
	Forecast,
	IndicatorSeries,
	QuoteSnapshot,
	SearchHit,
	StockReview,
} from '#/lib/types'
import { HORIZONS } from '#/lib/types'
import { buildFeatureSnapshot, buildIndicatorSeries, latestAtr } from '#/server/analysis/features'
import { runReview } from '#/server/analysis/pipeline'
import { heuristicForecast } from '#/server/analysis/predict'
import { withFallback } from '#/server/market'
import { saveReview } from '#/server/reviews'
import { getSettings, getWatchlist } from '#/server/store'

const horizonSchema = z
	.number()
	.refine((v): v is 1 | 5 | 20 => (HORIZONS as readonly number[]).includes(v), {
		message: 'Unsupported horizon',
	})

/** Enough history for a 200-day moving average plus a year of context. */
const LOOKBACK_DAYS = 760

export interface SymbolAnalysisPayload {
	symbol: string
	quote: QuoteSnapshot
	candles: Candle[]
	indicators: IndicatorSeries
	features: ReturnType<typeof buildFeatureSnapshot>
	atr: number
	provider: string
	degradedReason: string | null
}

export const getSymbolAnalysis = createServerFn({ method: 'GET' })
	.validator(z.object({ symbol: z.string().min(1).max(20), horizon: horizonSchema }))
	.handler(async ({ data }): Promise<SymbolAnalysisPayload> => {
		const settings = await getSettings()
		const symbol = data.symbol.trim().toUpperCase()

		const outcome = await withFallback(settings, async (provider) => {
			const [candles, quote] = await Promise.all([
				provider.getCandles(symbol, LOOKBACK_DAYS),
				provider.getQuote(symbol),
			])
			return { candles, quote }
		})

		const { candles, quote } = outcome.data
		return {
			symbol,
			quote,
			candles,
			indicators: buildIndicatorSeries(candles),
			features: buildFeatureSnapshot(symbol, candles, data.horizon),
			atr: latestAtr(candles),
			provider: outcome.provider,
			degradedReason: outcome.degradedReason,
		}
	})

export interface ReviewPayload {
	review: StockReview
	provider: string
	degradedReason: string | null
}

/**
 * The full staged review: triage -> per-dimension deep pass -> verdict.
 * Saved to the review store so its outcome can be scored later.
 */
export const runStockReview = createServerFn({ method: 'POST' })
	.validator(z.object({ symbol: z.string().min(1).max(20), horizon: horizonSchema }))
	.handler(async ({ data }): Promise<ReviewPayload> => {
		const settings = await getSettings()
		const symbol = data.symbol.trim().toUpperCase()

		const outcome = await withFallback(settings, (provider) =>
			provider.getCandles(symbol, LOOKBACK_DAYS)
		)
		const candles = outcome.data
		const features = buildFeatureSnapshot(symbol, candles, data.horizon)

		const review = await runReview(features, candles, {
			apiKey: settings.jevEnabled ? settings.typesafeKey || null : null,
			provider: outcome.provider,
		})

		if (!settings.jevEnabled) {
			review.notes = [
				'Jev is switched off in Settings - this is the local rule set only.',
				...review.notes.filter((n) => !n.startsWith('No Jev API key')),
			]
		}
		if (outcome.degradedReason) {
			review.notes = [...review.notes, `Prices are simulated: ${outcome.degradedReason}`]
		}

		// Only score reviews built on real prices - simulated ones would poison it.
		if (!outcome.degradedReason) await saveReview(review)

		return {
			review,
			provider: outcome.provider,
			degradedReason: outcome.degradedReason,
		}
	})

export interface WatchlistRow {
	symbol: string
	quote: QuoteSnapshot | null
	sparkline: number[]
	signalScore: number | null
	signal: Forecast['signal'] | null
	rsi14: number | null
	trend: string | null
	error: string | null
}

export interface WatchlistPayload {
	rows: WatchlistRow[]
	provider: string
	degradedReason: string | null
}

/**
 * The watchlist uses the local heuristic for its per-row tilt rather than
 * calling Jev once per symbol. One Jev call per row would be both slower and
 * wasteful; the detail page is where the real forecast is run.
 */
export const getWatchlistOverview = createServerFn({ method: 'GET' }).handler(
	async (): Promise<WatchlistPayload> => {
		const settings = await getSettings()
		const symbols = await getWatchlist()
		if (symbols.length === 0) {
			return { rows: [], provider: '', degradedReason: null }
		}

		let provider = ''
		let degradedReason: string | null = null

		const rows = await Promise.all(
			symbols.map(async (symbol): Promise<WatchlistRow> => {
				try {
					const outcome = await withFallback(settings, async (p) => {
						const [candles, quote] = await Promise.all([
							p.getCandles(symbol, 400),
							p.getQuote(symbol),
						])
						return { candles, quote }
					})
					provider = outcome.provider
					if (outcome.degradedReason) degradedReason = outcome.degradedReason

					const { candles, quote } = outcome.data
					const features = buildFeatureSnapshot(symbol, candles, settings.defaultHorizon)
					const forecast = heuristicForecast(features, latestAtr(candles), [])
					return {
						symbol,
						quote,
						sparkline: candles.slice(-60).map((c) => c.close),
						signalScore: forecast.signalScore,
						signal: forecast.signal,
						rsi14: features.momentum.rsi14,
						trend: forecast.regime.choice,
						error: null,
					}
				} catch (error) {
					return {
						symbol,
						quote: null,
						sparkline: [],
						signalScore: null,
						signal: null,
						rsi14: null,
						trend: null,
						error: error instanceof Error ? error.message : String(error),
					}
				}
			})
		)

		return { rows, provider, degradedReason }
	}
)

export const searchSymbols = createServerFn({ method: 'GET' })
	.validator(z.object({ query: z.string().min(1).max(50) }))
	.handler(async ({ data }): Promise<SearchHit[]> => {
		const settings = await getSettings()
		const outcome = await withFallback(settings, (provider) => provider.search(data.query))
		return outcome.data
	})

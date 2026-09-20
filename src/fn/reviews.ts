import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { CalibrationSummary, StockReview } from '#/lib/types'
import { withFallback } from '#/server/market'
import { calibration, deleteReview, listReviews, resolveOutcomes } from '#/server/reviews'
import { getSettings } from '#/server/store'

export const loadReviews = createServerFn({ method: 'GET' })
	.validator(z.object({ symbol: z.string().max(20).optional() }))
	.handler(async ({ data }): Promise<StockReview[]> => listReviews(data.symbol))

export const loadCalibration = createServerFn({ method: 'GET' }).handler(
	async (): Promise<CalibrationSummary> => calibration()
)

/**
 * Settle any review whose horizon has elapsed against real closes, then return
 * the refreshed history and calibration together.
 */
export const settleReviews = createServerFn({ method: 'POST' }).handler(
	async (): Promise<{
		resolved: number
		stillPending: number
		reviews: StockReview[]
		calibration: CalibrationSummary
	}> => {
		const settings = await getSettings()
		const result = await resolveOutcomes(async (symbol) => {
			const outcome = await withFallback(settings, (provider) => provider.getCandles(symbol, 400))
			// Never settle a real forecast against simulated prices.
			if (outcome.degradedReason) throw new Error(outcome.degradedReason)
			return outcome.data
		})
		return {
			...result,
			reviews: await listReviews(),
			calibration: await calibration(),
		}
	}
)

export const removeReview = createServerFn({ method: 'POST' })
	.validator(z.object({ id: z.string().min(1).max(64) }))
	.handler(async ({ data }): Promise<StockReview[]> => {
		await deleteReview(data.id)
		return listReviews()
	})

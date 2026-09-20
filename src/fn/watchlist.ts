import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { addToWatchlist, getWatchlist, removeFromWatchlist } from '#/server/store'

export const loadWatchlist = createServerFn({ method: 'GET' }).handler(
	async (): Promise<string[]> => getWatchlist()
)

export const addSymbol = createServerFn({ method: 'POST' })
	.validator(z.object({ symbol: z.string().min(1).max(20) }))
	.handler(async ({ data }): Promise<string[]> => addToWatchlist(data.symbol))

export const removeSymbol = createServerFn({ method: 'POST' })
	.validator(z.object({ symbol: z.string().min(1).max(20) }))
	.handler(async ({ data }): Promise<string[]> => removeFromWatchlist(data.symbol))

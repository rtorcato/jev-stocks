import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { PublicSettings } from '#/lib/types'
import { HORIZONS, PROVIDER_IDS } from '#/lib/types'
import { getPublicSettings, updateSettings } from '#/server/store'

export const loadSettings = createServerFn({ method: 'GET' }).handler(
	async (): Promise<PublicSettings> => getPublicSettings()
)

export const saveSettings = createServerFn({ method: 'POST' })
	.validator(
		z.object({
			provider: z.enum(PROVIDER_IDS).optional(),
			defaultHorizon: z
				.number()
				.refine((v): v is 1 | 5 | 20 => (HORIZONS as readonly number[]).includes(v))
				.optional(),
			jevEnabled: z.boolean().optional(),
			offlineDemo: z.boolean().optional(),
			alphaVantageKey: z.string().max(200).optional(),
			finnhubKey: z.string().max(200).optional(),
			typesafeKey: z.string().max(200).optional(),
		})
	)
	.handler(async ({ data }): Promise<PublicSettings> => updateSettings(data))

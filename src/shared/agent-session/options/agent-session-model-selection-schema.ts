import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const AgentSessionModelSelectionFrameSchema = lazyZodSchema(() =>
  z.object({
    model: z.string().nullable(),
    source: z.string(),
    sourceName: z.string().optional(),
    effort: z.string().optional()
  })
)

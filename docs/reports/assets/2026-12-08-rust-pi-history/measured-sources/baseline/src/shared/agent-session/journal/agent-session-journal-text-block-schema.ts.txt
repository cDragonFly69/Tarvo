import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { ProviderFrame } from './agent-session-journal-bounded-payload-schema'
import { AgentSessionModelSelectionFrameSchema } from '../options/agent-session-model-selection-schema'

export const AgentJournalTextBlockSchema = lazyZodSchema(() =>
  z.object({
    type: z.literal('text'),
    text: z.string(),
    presentation: z.string().optional(),
    tone: z.string().optional(),
    modelSelection: AgentSessionModelSelectionFrameSchema.optional(),
    providerFrame: ProviderFrame.optional()
  })
)

import * as z from 'zod'
import { AgentSessionTokenUsageSchema } from './agent-session-context-usage-schema'
import { MAX_CONTEXT_MODEL_ID_CHARS } from './agent-session-context-usage'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const AgentSessionTurnUsageSchema = lazyZodSchema(() =>
  z.object({
    scope: z.enum(['turn', 'last-request']),
    tokens: AgentSessionTokenUsageSchema,
    model: z.string().min(1).max(MAX_CONTEXT_MODEL_ID_CHARS).optional(),
    provider: z.string().min(1).max(MAX_CONTEXT_MODEL_ID_CHARS).optional()
  })
)

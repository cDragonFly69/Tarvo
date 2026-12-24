import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  isCcSwitchRouteBinding,
  type CcSwitchRouteBinding
} from '../../shared/cc-switch/cc-switch-types'

export const ccSwitchProvidersSchema = lazyZodSchema(() =>
  z
    .array(
      z.strictObject({
        id: z.string(),
        catalogRevision: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        name: z.string(),
        current: z.boolean(),
        authentication: z.enum(['api', 'official']).optional(),
        endpointFingerprint: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        models: z.array(
          z.strictObject({
            id: z.string(),
            label: z.string(),
            reasoningLevels: z.array(z.string()),
            reasoningUnavailable: z.literal(true).optional(),
            reasoningConfigured: z.literal(true).optional(),
            configured: z.literal(true).optional()
          })
        ),
        unavailableReason: z.string().optional(),
        builtinWebSearchUnavailable: z.literal(true).optional()
      })
    )
    .max(512)
)

export const ccSwitchResolvedProviderSchema = lazyZodSchema(() => {
  const common = {
    app: z.enum(['claude', 'codex', 'antigravity', 'dsh']),
    providerId: z.string(),
    name: z.string(),
    model: z.string(),
    identity: z.string().regex(/^[a-f0-9]{64}$/),
    endpointIdentity: z.string().regex(/^[a-f0-9]{64}$/),
    reasoningLevels: z.array(z.string()),
    claudeModelEnvironment: z.record(z.string(), z.string()).optional()
  }
  return z.discriminatedUnion('authentication', [
    z.strictObject({ ...common, authentication: z.literal('official') }),
    z.strictObject({
      ...common,
      authentication: z.literal('api'),
      baseURL: z.url().max(2048),
      key: z.string().min(1).max(4096),
      bearer: z.boolean(),
      protocol: z.enum(['anthropic', 'responses', 'chat-completions', 'gemini']),
      customHeaders: z.record(z.string(), z.string()).optional(),
      apiKeyEnv: z
        .string()
        .regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)
        .optional()
    })
  ])
})

export const ccSwitchSelectionSchema = lazyZodSchema(() =>
  z.strictObject({
    name: z.string(),
    binding: z.custom<CcSwitchRouteBinding>(isCcSwitchRouteBinding)
  })
)

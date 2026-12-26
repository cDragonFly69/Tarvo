import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  isCcSwitchEffort,
  isCcSwitchModelId,
  isCcSwitchRouteBinding,
  type CcSwitchRouteBinding
} from '../../shared/cc-switch/cc-switch-types'
import { DSH_SOURCE_ID } from './cc-switch-dsh-settings'

const dshProviderPatchModelSchema = () =>
  z.strictObject({
    id: z
      .string()
      .min(1)
      .max(512)
      .refine((value) => isCcSwitchModelId(value) && !value.includes('/')),
    name: z.string().min(1).max(256),
    contextWindow: z.number().int().positive().refine(Number.isSafeInteger).optional(),
    maxTokens: z.number().int().positive().refine(Number.isSafeInteger).optional(),
    input: z
      .array(z.string().regex(/^[a-z0-9_-]{1,32}$/i))
      .max(16)
      .optional(),
    reasoningEfforts: z
      .record(
        z.string().regex(/^[a-z0-9_-]{1,32}$/i),
        z.union([z.string().refine(isCcSwitchEffort), z.null()])
      )
      .optional()
  })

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
        .optional(),
      dshSourceId: z.string().regex(DSH_SOURCE_ID).optional(),
      dshBuiltinEndpoint: z.boolean().optional(),
      dshProviderPatchModels: z.array(dshProviderPatchModelSchema()).max(256).optional()
    })
  ])
})

export const ccSwitchSelectionSchema = lazyZodSchema(() =>
  z.strictObject({
    name: z.string(),
    binding: z.custom<CcSwitchRouteBinding>(isCcSwitchRouteBinding)
  })
)

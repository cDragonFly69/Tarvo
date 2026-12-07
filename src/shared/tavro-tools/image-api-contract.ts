import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { isCcSwitchModelId } from '../cc-switch/cc-switch-types'

export const imageModelId = lazyZodSchema(() =>
  z.string().trim().refine(isCcSwitchModelId, 'Invalid image model ID')
)
export const imageApiCredential = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('manual') }),
    z.strictObject({
      kind: z.literal('cc-switch'),
      app: z.enum(['claude', 'codex']),
      providerId: z.string().regex(/^ccs-[a-f0-9]{64}$/),
      model: imageModelId
    })
  ])
)
export const imageApiFormat = lazyZodSchema(() =>
  z.enum([
    'gpt-image',
    'openai-compatible',
    'gemini-generate',
    'gemini-imagen',
    'openai-chat-image'
  ])
)
export type ImageApiFormat = z.infer<typeof imageApiFormat>

export const imageApiProfileFields = lazyZodSchema(() =>
  z.strictObject({
    name: z.string().trim().min(1).max(100),
    baseUrl: z.string().trim().max(4096),
    model: imageModelId,
    format: imageApiFormat,
    credential: imageApiCredential
  })
)
export const imageApiProfileInput = lazyZodSchema(() =>
  imageApiProfileFields.extend({
    id: z.string().uuid().optional(),
    revision: z.string().uuid().optional(),
    key: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .regex(/^[\x21-\x7e]+$/)
      .optional()
  })
)
export const imageApiProfileSchema = lazyZodSchema(() =>
  imageApiProfileFields.extend({ id: z.string().uuid(), revision: z.string().uuid() })
)
export const imageApiProfileRef = lazyZodSchema(() =>
  z.strictObject({ id: z.string().uuid(), revision: z.string().uuid() })
)
export type ImageApiProfile = z.infer<typeof imageApiProfileSchema>
export type ImageApiProfileInput = z.infer<typeof imageApiProfileInput>
export type ImageApiProfileRef = z.infer<typeof imageApiProfileRef>
export type ImageApiCredential = z.infer<typeof imageApiCredential>
export type ImageApiProviderOption = {
  name: string
  baseUrl?: string
  models?: string[]
  defaultFormat?: ImageApiFormat
  credential: Extract<ImageApiCredential, { kind: 'cc-switch' }>
}
export type ImageApiProviders = { providers: ImageApiProviderOption[]; error?: string }

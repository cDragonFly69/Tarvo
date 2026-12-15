import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const TRANSLATION_TEXT_LIMIT = 32_000
export const translationText = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(TRANSLATION_TEXT_LIMIT)
    .refine((value) => value.trim() !== '')
)
export const translationProtocol = lazyZodSchema(() =>
  z.enum(['deepseek', 'openai-compatible', 'responses', 'anthropic'])
)
export const translationModel = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((value) => !/\p{Cc}/u.test(value) && !value.includes('://'))
)
export const translationSource = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('profile'), id: z.string().uuid() }),
    z.strictObject({
      kind: z.literal('cc-switch'),
      app: z.enum(['claude', 'codex']),
      id: z.string().min(1).max(512),
      model: translationModel
    })
  ])
)
export const translationProfileFields = lazyZodSchema(() =>
  z.strictObject({
    name: z.string().trim().min(1).max(100),
    protocol: translationProtocol,
    baseUrl: z.string().trim().min(1).max(4096),
    model: translationModel
  })
)
export const translationProfileInput = lazyZodSchema(() =>
  translationProfileFields.extend({
    id: z.string().uuid().optional(),
    activate: z.literal(true).optional(),
    key: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .regex(/^[\x21-\x7e]+$/)
      .optional()
  })
)
export const translationFlags = lazyZodSchema(() =>
  z.strictObject({ outgoing: z.boolean(), incoming: z.boolean() })
)
const journalId = lazyZodSchema(() => z.string().min(1).max(512))
export const outgoingTranslationRequest = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().uuid(),
    text: translationText
  })
)
export const incomingTranslationRequest = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().uuid(),
    sessionId: journalId,
    itemId: journalId,
    revision: z.number().int().nonnegative(),
    manual: z.literal(true).optional()
  })
)

export type TranslationProtocol = z.infer<typeof translationProtocol>
export type TranslationFlags = z.infer<typeof translationFlags>
export type TranslationProfileInput = z.infer<typeof translationProfileInput>
export type TranslationProfile = z.infer<typeof translationProfileFields> & { id: string }
export type TranslationSource = z.infer<typeof translationSource>
export type TranslationProviderOption = {
  app: 'claude' | 'codex'
  id: string
  name: string
  models: string[]
  unavailableReason?: string
}
export type TranslationState = TranslationFlags & {
  source: TranslationSource | null
  profiles: TranslationProfile[]
  revision: number
}
export type TranslationResult =
  | { state: 'translated'; text: string }
  | { state: 'skipped' }
  | { state: 'not-completed' }
export type TranslationProgress = { id: string; text: string }
export type IncomingTranslationRequest = z.infer<typeof incomingTranslationRequest>
export type OutgoingTranslationRequest = z.infer<typeof outgoingTranslationRequest>

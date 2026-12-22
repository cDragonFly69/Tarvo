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
export const translationMode = lazyZodSchema(() => z.enum(['local', 'api']))
export const localTranslationModelId = lazyZodSchema(() =>
  z.enum(['qwen2.5-3b', 'qwen2.5-1.5b', 'qwen2.5-7b'])
)
export const localTranslationSettings = lazyZodSchema(() =>
  z.strictObject({
    modelId: localTranslationModelId,
    idleSleepEnabled: z.boolean(),
    idleSleepMinutes: z.number().int().min(1).max(120)
  })
)
export const localTranslationSettingsPatch = lazyZodSchema(() =>
  z.strictObject({
    modelId: localTranslationModelId.optional(),
    idleSleepEnabled: z.boolean().optional(),
    idleSleepMinutes: z.number().int().min(1).max(120).optional()
  })
)

export type LocalTranslationModelId = z.infer<typeof localTranslationModelId>
export type LocalTranslationModelOption = {
  id: LocalTranslationModelId
  label: string
  recommended?: boolean
}

export const LOCAL_TRANSLATION_MODEL_OPTIONS: readonly LocalTranslationModelOption[] = [
  {
    id: 'qwen2.5-3b',
    label: '阿里通义轻量版（推荐 · 约 2.1 GB）',
    recommended: true
  },
  {
    id: 'qwen2.5-1.5b',
    label: '阿里通义极速版（约 1.1 GB）'
  },
  {
    id: 'qwen2.5-7b',
    label: '阿里通义高精度版（约 4.7 GB）'
  }
] as const

export const DEFAULT_LOCAL_TRANSLATION_SETTINGS: z.infer<typeof localTranslationSettings> = {
  modelId: 'qwen2.5-3b',
  idleSleepEnabled: true,
  idleSleepMinutes: 10
}

export type LocalTranslationInstallState =
  | { status: 'idle' }
  | {
      status: 'downloading'
      modelId: LocalTranslationModelId
      phase: 'engine' | 'model'
      downloadedBytes: number
      totalBytes: number
      percent: number
      bytesPerSec: number
    }
  | { status: 'verifying'; modelId: LocalTranslationModelId }
  | { status: 'starting'; modelId: LocalTranslationModelId }
  | { status: 'error'; modelId: LocalTranslationModelId; message: string }

export type LocalTranslationRuntimeStatus = {
  installedModels: LocalTranslationModelId[]
  engineInstalled: boolean
  runtimeState: 'stopped' | 'starting' | 'running' | 'sleeping'
  activeModelId: LocalTranslationModelId | null
  installState: LocalTranslationInstallState
}

export const EMPTY_LOCAL_TRANSLATION_STATUS: LocalTranslationRuntimeStatus = {
  installedModels: [],
  engineInstalled: false,
  runtimeState: 'stopped',
  activeModelId: null,
  installState: { status: 'idle' }
}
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
export type TranslationMode = z.infer<typeof translationMode>
export type LocalTranslationSettings = z.infer<typeof localTranslationSettings>
export type LocalTranslationSettingsPatch = z.infer<typeof localTranslationSettingsPatch>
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
  mode: TranslationMode
  local: LocalTranslationSettings
  localStatus: LocalTranslationRuntimeStatus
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

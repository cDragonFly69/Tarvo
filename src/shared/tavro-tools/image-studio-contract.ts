import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  imageApiCredential,
  imageApiFormat,
  imageApiProfileRef,
  imageModelId
} from './image-api-contract'

export const MAX_STUDIO_IMAGES = 12
export const MAX_STUDIO_PROMPT_LENGTH = 8000
export const MAX_STUDIO_IMAGE_BYTES = 20 * 1024 * 1024
export const MAX_STUDIO_REFERENCE_IMAGES = 4
const accountId = lazyZodSchema(() => z.string().min(1).max(128))

export const studioAspectRatio = lazyZodSchema(() => z.enum(['1:1', '16:9', '9:16', '4:3', '3:2']))
export type StudioAspectRatio = z.infer<typeof studioAspectRatio>

export const studioImageQuality = lazyZodSchema(() => z.enum(['standard', 'hd']))
export type StudioImageQuality = z.infer<typeof studioImageQuality>

export const studioImageMime = lazyZodSchema(() =>
  z.enum(['image/png', 'image/jpeg', 'image/webp'])
)
export type StudioImageMime = z.infer<typeof studioImageMime>

export const studioReferenceImageInput = lazyZodSchema(() =>
  z.strictObject({
    name: z.string().trim().min(1).max(200),
    mime: studioImageMime,
    dataBase64: z
      .string()
      .min(1)
      .max(Math.ceil(MAX_STUDIO_IMAGE_BYTES / 3) * 4 + 64)
  })
)
export type StudioReferenceImageInput = z.infer<typeof studioReferenceImageInput>

export const studioCcSwitchSource = lazyZodSchema(() =>
  z.strictObject({
    name: z.string().trim().min(1).max(120),
    credential: imageApiCredential,
    format: imageApiFormat.optional()
  })
)
export type StudioCcSwitchSource = z.infer<typeof studioCcSwitchSource>

const imageStudioJobBaseFields = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().uuid(),
    prompt: z.string().trim().min(1).max(MAX_STUDIO_PROMPT_LENGTH),
    count: z.number().int().min(1).max(MAX_STUDIO_IMAGES),
    accountIds: z
      .array(accountId)
      .max(MAX_STUDIO_IMAGES)
      .refine((ids) => new Set(ids).size === ids.length),
    apiProfile: imageApiProfileRef.optional(),
    ccSwitchSource: studioCcSwitchSource.optional(),
    model: imageModelId.optional(),
    aspectRatio: studioAspectRatio.optional(),
    quality: studioImageQuality.optional(),
    referenceImageCount: z.number().int().min(0).max(MAX_STUDIO_REFERENCE_IMAGES).optional(),
    rotateOnQuota: z.boolean()
  })
)

const imageStudioStartFields = lazyZodSchema(() =>
  imageStudioJobBaseFields.extend({
    referenceImages: z.array(studioReferenceImageInput).max(MAX_STUDIO_REFERENCE_IMAGES).optional()
  })
)

function hasOneImageSource(input: {
  apiProfile?: unknown
  ccSwitchSource?: unknown
  accountIds: readonly string[]
  rotateOnQuota: boolean
}): boolean {
  const apiCount = (input.apiProfile ? 1 : 0) + (input.ccSwitchSource ? 1 : 0)
  if (apiCount > 1) {
    return false
  }
  return apiCount === 1
    ? input.accountIds.length === 0 && !input.rotateOnQuota
    : input.accountIds.length > 0
}

export const imageStudioStartInput = lazyZodSchema(() =>
  imageStudioStartFields.refine(hasOneImageSource, '请选择账号或一项 API 配置。')
)
export type ImageStudioStartInput = z.infer<typeof imageStudioStartInput>

export type ImageStudioAccount = {
  id: string
  name: string
  provider?: 'codex' | 'antigravity'
  source?: 'system' | 'managed'
  plan: string | null
  ready: boolean
  reason?: string
}

export const studioImageSummary = lazyZodSchema(() =>
  z.object({
    id: z.string().uuid(),
    name: z.string(),
    mime: studioImageMime,
    bytes: z.number().int().positive().max(MAX_STUDIO_IMAGE_BYTES),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    accountName: z.string()
  })
)
export type StudioImageSummary = z.infer<typeof studioImageSummary>
export type StudioImageBytes = { mime: StudioImageMime; bytes: Uint8Array }

export const imageStudioJobSchema = lazyZodSchema(() =>
  imageStudioJobBaseFields
    .extend({
      createdAt: z.string(),
      state: z.enum([
        'queued',
        'running',
        'completed',
        'paused',
        'failed',
        'cancelled',
        'unconfirmed'
      ]),
      images: z.array(studioImageSummary),
      error: z.string().optional(),
      attempts: z.array(
        z.object({
          id: z.string().min(1).max(200).optional(),
          accountName: z.string(),
          state: z.enum(['running', 'completed', 'quota', 'failed', 'cancelled', 'unconfirmed']),
          detail: z.string().optional()
        })
      )
    })
    .refine(hasOneImageSource)
    .transform((job) => ({
      ...job,
      // Earlier local receipts were append-only and had no attempt ID; preserve their order identity.
      attempts: job.attempts.map((attempt, index) => ({
        ...attempt,
        id: attempt.id ?? `${job.id}:attempt:${index + 1}`
      }))
    }))
)
export type ImageStudioJob = z.infer<typeof imageStudioJobSchema>

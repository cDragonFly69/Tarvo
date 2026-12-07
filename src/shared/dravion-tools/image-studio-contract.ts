import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { imageApiProfileRef, imageModelId } from './image-api-contract'

export const MAX_STUDIO_IMAGES = 12
export const MAX_STUDIO_PROMPT_LENGTH = 8000
export const MAX_STUDIO_IMAGE_BYTES = 20 * 1024 * 1024
const accountId = lazyZodSchema(() => z.string().min(1).max(128))

const imageStudioStartFields = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().uuid(),
    prompt: z.string().trim().min(1).max(MAX_STUDIO_PROMPT_LENGTH),
    count: z.number().int().min(1).max(MAX_STUDIO_IMAGES),
    accountIds: z
      .array(accountId)
      .max(MAX_STUDIO_IMAGES)
      .refine((ids) => new Set(ids).size === ids.length),
    apiProfile: imageApiProfileRef.optional(),
    model: imageModelId.optional(),
    rotateOnQuota: z.boolean()
  })
)
function hasOneImageSource(input: z.infer<typeof imageStudioStartFields>): boolean {
  return input.apiProfile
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
  source?: 'system' | 'managed'
  plan: string | null
  ready: boolean
  reason?: string
}

export const studioImageMime = lazyZodSchema(() =>
  z.enum(['image/png', 'image/jpeg', 'image/webp'])
)
export type StudioImageMime = z.infer<typeof studioImageMime>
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
  imageStudioStartFields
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

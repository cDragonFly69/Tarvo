import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

export const eventSchema = lazyZodSchema(() =>
  z.object({ type: z.string().nullish() }).passthrough()
)
const openAiBodySchema = lazyZodSchema(() =>
  z
    .object({
      content: z.unknown().nullish(),
      reasoning_content: z.unknown().nullish(),
      reasoning: z.unknown().nullish(),
      refusal: z.unknown().nullish(),
      tool_calls: z.array(z.unknown()).nullish()
    })
    .passthrough()
)
export const choiceSchema = lazyZodSchema(() =>
  z
    .object({
      index: z.number().int().nonnegative().nullish(),
      finish_reason: z.string().nullish(),
      delta: openAiBodySchema.nullish(),
      message: openAiBodySchema.nullish()
    })
    .passthrough()
)
export const blockSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: z.string().nullish() }).passthrough(),
    z
      .object({
        type: z.literal('thinking'),
        thinking: z.string().nullish(),
        signature: z.string().nullish()
      })
      .passthrough(),
    z.object({ type: z.literal('redacted_thinking'), data: z.string().nullish() }).passthrough()
  ])
)
export const deltaSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('text_delta'), text: z.string().nullish() }).passthrough(),
    z.object({ type: z.literal('thinking_delta'), thinking: z.string().nullish() }).passthrough(),
    z.object({ type: z.literal('signature_delta'), signature: z.string().nullish() }).passthrough()
  ])
)
export const messageStartSchema = lazyZodSchema(() =>
  z
    .object({
      role: z.literal('assistant').nullish(),
      content: z.array(z.unknown()).nullish()
    })
    .passthrough()
    .nullish()
)
export const stopDeltaSchema = lazyZodSchema(() =>
  z.object({ stop_reason: z.string().nullish() }).passthrough()
)

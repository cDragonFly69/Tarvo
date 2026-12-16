// Adapted from Dravion apps/desktop-client/host/translation-stream.ts (Apache-2.0).
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { textFromContent, translationJsonText } from './translation-json-text'

export class TranslationStreamError extends Error {}

const fail = (message = '翻译 API 未返回完整正文，原文已保留。') =>
  new TranslationStreamError(message)

const eventSchema = lazyZodSchema(() => z.object({ type: z.string().optional() }).passthrough())
const blockSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: z.string() }).passthrough(),
    z
      .object({
        type: z.literal('thinking'),
        thinking: z.string(),
        signature: z.string().optional()
      })
      .passthrough(),
    z.object({ type: z.literal('redacted_thinking'), data: z.string() }).passthrough()
  ])
)
const deltaSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('text_delta'), text: z.string() }).passthrough(),
    z.object({ type: z.literal('thinking_delta'), thinking: z.string() }).passthrough(),
    z.object({ type: z.literal('signature_delta'), signature: z.string() }).passthrough()
  ])
)
const choiceSchema = lazyZodSchema(() =>
  z
    .object({
      index: z.number().int().nonnegative().optional(),
      finish_reason: z.string().nullable().optional(),
      delta: z
        .object({
          content: z.unknown().optional(),
          refusal: z.unknown().optional(),
          tool_calls: z.array(z.unknown()).optional()
        })
        .passthrough()
        .optional(),
      message: z
        .object({
          content: z.unknown().optional(),
          refusal: z.unknown().optional(),
          tool_calls: z.array(z.unknown()).optional()
        })
        .passthrough()
        .optional()
    })
    .passthrough()
)

/** Normalizes Anthropic, Responses and OpenAI compatible events into one bounded text stream. */
export function translationStream(
  _protocol: 'anthropic' | 'responses' | 'openai-compatible' | 'deepseek'
) {
  let started = false,
    stopped = false,
    stopAttempted = false,
    done = false,
    text = ''
  const blocks = new Map<number, 'text' | 'thinking' | 'redacted_thinking'>()
  const seenBlocks = new Set<number>()

  function consumeOpenAiChunk(event: Record<string, unknown>): void {
    const choices = event.choices
    if (!Array.isArray(choices)) {
      throw fail('翻译 API 返回了无效的翻译事件。')
    }
    for (const rawChoice of choices) {
      const parsed = choiceSchema.safeParse(rawChoice)
      if (!parsed.success) {
        throw fail('翻译 API 返回了无效的翻译事件。')
      }
      const choice = parsed.data
      const body = choice.delta ?? choice.message
      if (body) {
        if (body.refusal || body.tool_calls?.length) {
          throw fail('翻译 API 返回了非正文内容，未采用这份结果。')
        }
        // Reasoning fields may accompany the answer on thinking models.
        if (body.content !== undefined && body.content !== null) {
          const content = textFromContent(body.content)
          if (content === undefined) {
            throw fail('翻译 API 返回了无效的翻译事件。')
          }
          text += content
        }
      }
      if (choice.finish_reason !== undefined && choice.finish_reason !== null) {
        if (choice.finish_reason !== 'stop' && choice.finish_reason !== 'end_turn') {
          throw fail('翻译 API 未完整结束，原文已保留。')
        }
        stopped = true
      }
    }
  }

  function consumeEvent(raw: unknown): { text: string; done: boolean } {
    const parsed = eventSchema.safeParse(raw)
    if (!parsed.success) {
      throw fail('翻译 API 返回了无效的流事件，原文已保留。')
    }
    const event = parsed.data
    const type = event.type
    if (
      done ||
      type === 'error' ||
      type === 'response.failed' ||
      type === 'response.incomplete' ||
      type === 'response.error'
    ) {
      throw fail()
    }
    if ('choices' in event) {
      consumeOpenAiChunk(event)
      return { text, done }
    }
    if (type === 'message_start') {
      if (started) {
        throw fail()
      }
      const message = z
        .object({
          role: z.literal('assistant').optional(),
          content: z.array(z.unknown()).optional()
        })
        .passthrough()
        .safeParse(event.message)
      if (!message.success) {
        throw fail('翻译 API 返回了无效的翻译事件。')
      }
      started = true
      return { text, done }
    }
    if (type === 'content_block_start') {
      const index = z.number().int().nonnegative().safeParse(event.index)
      const block = blockSchema.safeParse(event.content_block)
      if (!index.success || !block.success) {
        throw fail('翻译 API 返回了无效的翻译事件。')
      }
      if (stopped || blocks.size || seenBlocks.has(index.data)) {
        throw fail()
      }
      started = true
      blocks.set(index.data, block.data.type)
      seenBlocks.add(index.data)
      if (block.data.type === 'text') {
        text += block.data.text
      }
      return { text, done }
    }
    if (type === 'content_block_delta') {
      const index = z.number().int().nonnegative().safeParse(event.index)
      const delta = deltaSchema.safeParse(event.delta)
      if (!index.success || !delta.success) {
        throw fail('翻译 API 返回了无效的翻译事件。')
      }
      const block = blocks.get(index.data)
      const matches = delta.data.type === 'text_delta' ? block === 'text' : block === 'thinking'
      if (stopped || !block || !matches) {
        throw fail()
      }
      // Reasoning and signatures belong to the provider stream, never to the translation.
      if (delta.data.type === 'text_delta') {
        text += delta.data.text
      }
      return { text, done }
    }
    if (type === 'content_block_stop') {
      const index = z.number().int().safeParse(event.index)
      if (!index.success || !blocks.delete(index.data)) {
        throw fail()
      }
      return { text, done }
    }
    if (type === 'message_delta') {
      if (!started || stopped || blocks.size) {
        throw fail()
      }
      const delta = z
        .object({ stop_reason: z.string().nullable().optional() })
        .passthrough()
        .safeParse(event.delta)
      if (!delta.success) {
        throw fail('翻译 API 返回了无效的翻译事件。')
      }
      stopAttempted = true
      if (delta.data.stop_reason === 'end_turn' || delta.data.stop_reason === 'stop_sequence') {
        stopped = true
      } else if (delta.data.stop_reason != null) {
        throw fail('翻译 API 未完整结束，原文已保留。')
      }
      return { text, done }
    }
    if (type === 'message_stop') {
      if (blocks.size || (stopAttempted && !stopped)) {
        throw fail()
      }
      done = true
      stopped = true
      return { text, done }
    }
    if (type === 'response.output_text.delta') {
      const delta = z.string().safeParse(event.delta)
      if (!delta.success) {
        throw fail('翻译 API 返回了无效的翻译事件。')
      }
      text += delta.data
      return { text, done }
    }
    if (type === 'response.output_text.done') {
      if (typeof event.text === 'string' && !text) {
        text = event.text
      }
      return { text, done }
    }
    if (type === 'response.completed') {
      const response = event.response
      if (response && typeof response === 'object' && !Array.isArray(response)) {
        const status = (response as Record<string, unknown>).status
        if (status !== undefined && status !== 'completed') {
          throw fail('翻译 API 未完整结束，原文已保留。')
        }
        const final = translationJsonText(response)
        if (final) {
          text = final
        }
      }
      done = true
      stopped = true
      return { text, done }
    }
    if (type === 'ping') {
      return { text, done }
    }
    if (type === 'message' && Array.isArray(event.content)) {
      const complete = translationJsonText(event)
      if (complete === undefined) {
        throw fail('翻译 API 返回了无效的翻译事件。')
      }
      text = complete
      done = true
      stopped = true
      return { text, done }
    }
    if (type === undefined) {
      const complete = translationJsonText(event)
      if (complete !== undefined) {
        text = complete
        done = true
        stopped = true
        return { text, done }
      }
      throw fail('翻译 API 返回了无效的流事件，原文已保留。')
    }
    // Unknown lifecycle events without text are ignored for relay compatibility.
    return { text, done }
  }

  return {
    consume(raw: unknown): { text: string; done: boolean } {
      try {
        return consumeEvent(raw)
      } catch (error) {
        if (error instanceof TranslationStreamError) {
          throw error
        }
        throw fail('翻译 API 返回了无效的流事件，原文已保留。')
      }
    }
  }
}

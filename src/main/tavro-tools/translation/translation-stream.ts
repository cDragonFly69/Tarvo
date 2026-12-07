// Adapted from Dravion apps/desktop-client/host/translation-stream.ts (Apache-2.0).
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

const eventSchema = lazyZodSchema(() => z.object({ type: z.string() }).passthrough())
const fail = () => new Error('翻译 API 未返回完整正文，原文已保留。')
const messageSchema = lazyZodSchema(() =>
  z
    .object({
      type: z.literal('message'),
      content: z.array(z.object({ type: z.literal('output_text'), text: z.string() }).passthrough())
    })
    .passthrough()
)

/** Protocol terminal events normalize into the same bounded text stream as Chat Completions. */
export function translationStream(protocol: 'anthropic' | 'responses') {
  let started = false,
    stopped = false,
    done = false,
    text = ''
  const blocks = new Map<number, 'text' | 'thinking' | 'redacted_thinking'>()
  const seenBlocks = new Set<number>()
  return {
    consume(raw: unknown): { text: string; done: boolean } {
      const event = eventSchema.parse(raw)
      if (
        done ||
        event.type === 'error' ||
        event.type === 'response.failed' ||
        event.type === 'response.incomplete'
      ) {
        throw fail()
      }
      if (protocol === 'anthropic') {
        if (event.type === 'message_start') {
          if (started) {
            throw fail()
          }
          const message = z
            .object({ role: z.literal('assistant'), content: z.array(z.unknown()).length(0) })
            .passthrough()
            .parse(event.message)
          started = message.role === 'assistant'
        } else if (event.type === 'content_block_start') {
          const index = z.number().int().nonnegative().parse(event.index)
          const block = z
            .discriminatedUnion('type', [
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
            .parse(event.content_block)
          if (!started || stopped || blocks.size || seenBlocks.has(index)) {
            throw fail()
          }
          blocks.set(index, block.type)
          seenBlocks.add(index)
          if (block.type === 'text') {
            text += block.text
          }
        } else if (event.type === 'content_block_delta') {
          const block = blocks.get(z.number().int().nonnegative().parse(event.index))
          const delta = z
            .discriminatedUnion('type', [
              z.object({ type: z.literal('text_delta'), text: z.string() }).passthrough(),
              z.object({ type: z.literal('thinking_delta'), thinking: z.string() }).passthrough(),
              z.object({ type: z.literal('signature_delta'), signature: z.string() }).passthrough()
            ])
            .parse(event.delta)
          if (
            stopped ||
            !block ||
            (delta.type === 'text_delta' ? block !== 'text' : block !== 'thinking')
          ) {
            throw fail()
          }
          // Reasoning and signatures belong to the provider stream, never to the translation.
          if (delta.type === 'text_delta') {
            text += delta.text
          }
        } else if (event.type === 'content_block_stop') {
          if (!blocks.delete(z.number().int().parse(event.index))) {
            throw fail()
          }
        } else if (event.type === 'message_delta') {
          const delta = z
            .object({ stop_reason: z.literal('end_turn') })
            .passthrough()
            .parse(event.delta)
          if (!started || stopped || blocks.size) {
            throw fail()
          }
          stopped = delta.stop_reason === 'end_turn'
        } else if (event.type === 'message_stop') {
          if (!stopped || blocks.size) {
            throw fail()
          }
          done = true
        } else if (event.type !== 'ping') {
          throw fail()
        }
      } else {
        if (event.type === 'response.output_text.delta') {
          text += z.string().parse(event.delta)
        } else if (event.type === 'response.completed') {
          const response = z
            .object({
              status: z.literal('completed'),
              output: z.array(
                z.union([messageSchema, z.object({ type: z.literal('reasoning') }).passthrough()])
              )
            })
            .passthrough()
            .parse(event.response)
          const final = response.output
            .filter((item) => item.type === 'message')
            .flatMap((item) => messageSchema.parse(item).content.map((part) => part.text))
            .join('')
          if (final !== text) {
            throw fail()
          }
          done = true
        } else if (
          event.type === 'response.output_item.added' ||
          event.type === 'response.output_item.done'
        ) {
          const item = z
            .object({ type: z.enum(['message', 'reasoning']) })
            .passthrough()
            .parse(event.item)
          if (item.type === 'message' && event.type.endsWith('.done')) {
            messageSchema.parse(item)
          }
        } else if (
          event.type === 'response.content_part.added' ||
          event.type === 'response.content_part.done'
        ) {
          z.object({ type: z.literal('output_text') })
            .passthrough()
            .parse(event.part)
        } else if (
          ![
            'response.created',
            'response.in_progress',
            'response.output_text.done',
            'response.reasoning_summary_part.added',
            'response.reasoning_summary_part.done',
            'response.reasoning_summary_text.delta',
            'response.reasoning_summary_text.done'
          ].includes(event.type)
        ) {
          throw fail()
        }
      }
      return { text, done }
    }
  }
}

import { expect, test } from 'vitest'
import { translationStream } from './translation-stream'

const start = { type: 'message_start', message: { role: 'assistant', content: [] } }
const stop = { type: 'message_delta', delta: { stop_reason: 'end_turn' } }

test('Anthropic reasoning and signatures never become translated text', () => {
  const stream = translationStream('anthropic')
  const reasoning = [
    start,
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'thinking_delta', thinking: 'private reasoning' }
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'signature_delta', signature: 'signature' }
    },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'content_block_start',
      index: 1,
      content_block: { type: 'redacted_thinking', data: 'opaque' }
    },
    { type: 'content_block_stop', index: 1 }
  ]
  for (const event of reasoning) {
    expect(stream.consume(event)).toEqual({ text: '', done: false })
  }
  expect(
    stream.consume({
      type: 'content_block_start',
      index: 2,
      content_block: { type: 'text', text: 'Good ' }
    })
  ).toEqual({ text: 'Good ', done: false })
  expect(
    stream.consume({
      type: 'content_block_delta',
      index: 2,
      delta: { type: 'text_delta', text: 'morning.' }
    })
  ).toEqual({ text: 'Good morning.', done: false })
  stream.consume({ type: 'content_block_stop', index: 2 })
  expect(stream.consume(stop).done).toBe(false)
  expect(stream.consume({ type: 'message_stop' })).toEqual({ text: 'Good morning.', done: true })
})

test.each([
  { type: 'text_delta', text: 'must not escape reasoning' },
  { type: 'thinking_delta', thinking: 123 },
  { type: 'signature_delta', signature: null }
])('rejects malformed or mismatched reasoning delta $type', (delta) => {
  const stream = translationStream('anthropic')
  stream.consume(start)
  stream.consume({
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'thinking', thinking: '' }
  })
  expect(() => stream.consume({ type: 'content_block_delta', index: 0, delta })).toThrow()
})

test('requires closed blocks and a successful terminal event', () => {
  const stream = translationStream('anthropic')
  stream.consume(start)
  stream.consume({
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'text', text: 'partial' }
  })
  expect(() => stream.consume(stop)).toThrow()
  stream.consume({ type: 'content_block_stop', index: 0 })
  expect(() =>
    stream.consume({ type: 'message_delta', delta: { stop_reason: 'max_tokens' } })
  ).toThrow()
  expect(() => stream.consume({ type: 'message_stop' })).toThrow()
  expect(() =>
    stream.consume({
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: 'reused' }
    })
  ).toThrow()
})

test('rejects tool blocks instead of treating them as a translation', () => {
  const stream = translationStream('anthropic')
  stream.consume(start)
  expect(() =>
    stream.consume({
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'tool', name: 'execute', input: {} }
    })
  ).toThrow()
})

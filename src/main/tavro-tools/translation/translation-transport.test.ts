import { expect, test } from 'vitest'
import type { TranslationProtocol } from '../../../shared/tavro-tools/chat-translation-contract'
import {
  resolveTranslationProvider,
  translateWithProvider,
  type TranslationProviderConfig
} from './translation-transport'

const KEY = 'sk-test-secret'
const ENCODER = new TextEncoder()

function byteChunks(text: string, size = 7): Uint8Array[] {
  const bytes = ENCODER.encode(text)
  const chunks: Uint8Array[] = []
  for (let start = 0; start < bytes.length; start += size) {
    chunks.push(bytes.slice(start, start + size))
  }
  return chunks
}

function streamResponse(value: string | Uint8Array[], contentType = 'text/event-stream'): Response {
  const chunks = typeof value === 'string' ? [ENCODER.encode(value)] : value
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }
      controller.close()
    }
  })
  return new Response(stream, { status: 200, headers: { 'Content-Type': contentType } })
}

function provider(
  protocol: TranslationProtocol,
  overrides: Partial<TranslationProviderConfig> = {}
): ReturnType<typeof resolveTranslationProvider> {
  return resolveTranslationProvider({
    key: KEY,
    baseUrl: 'https://kernex.example.test/v1',
    model: 'deepseek-flash',
    protocol,
    ...overrides
  })
}

async function run(
  protocol: TranslationProtocol,
  send: (url: string, init?: RequestInit) => Promise<Response>,
  overrides: Partial<TranslationProviderConfig> = {}
) {
  const snapshots: string[] = []
  const result = await translateWithProvider(
    send,
    provider(protocol, overrides),
    'translate this',
    new AbortController().signal,
    (text) => snapshots.push(text)
  )
  return { result, snapshots }
}

function anthropicEvent(payload: { type: string }): string {
  return `event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`
}

test('Kernex OpenAI compatible SSE skips reasoning, tolerates CRLF and chunk boundaries', async () => {
  const sse = [
    ': keep-alive\r\n\r\n',
    `data:${JSON.stringify({
      choices: [
        {
          index: 0,
          delta: { role: 'assistant', reasoning_content: '内部推理' },
          finish_reason: null
        }
      ]
    })}\r\n\r\n`,
    'data: {"choices":[{"index":0,"delta":{"reasoning_content":"继续思考"},"finish_reason":null}]}\r\n\r\n',
    `data:${JSON.stringify({
      choices: [{ index: 0, delta: { content: '你好，' }, finish_reason: null }]
    })}\r\n\r\n`,
    `data:${JSON.stringify({
      choices: [{ index: 0, delta: { content: '世界' }, finish_reason: null }]
    })}\r\n\r\n`,
    `data:${JSON.stringify({
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
    })}\r\n\r\n`,
    'data: [DONE]\r\n\r\n'
  ].join('')
  let seen: { url: string; headers: Headers; body: Record<string, unknown> } | undefined
  const { result, snapshots } = await run(
    'openai-compatible',
    async (url, init) => {
      seen = {
        url,
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>
      }
      return streamResponse(byteChunks(sse))
    },
    {
      customHeaders: {
        'x-kernex-tenant': 'alpha',
        Authorization: 'Bearer attacker',
        'Content-Type': 'text/plain'
      }
    }
  )

  expect(result).toBe('你好，世界')
  expect(snapshots.at(-1)).toBe('你好，世界')
  expect(snapshots.every((text) => !text.includes('推理') && !text.includes('思考'))).toBe(true)
  expect(seen?.url).toBe('https://kernex.example.test/v1/chat/completions')
  expect(seen?.body.stream).toBe(true)
  expect(seen?.body.model).toBe('deepseek-flash')
  expect(seen?.headers.get('authorization')).toBe(`Bearer ${KEY}`)
  expect(seen?.headers.get('x-kernex-tenant')).toBe('alpha')
  expect(seen?.headers.get('content-type')).toBe('application/json')
  expect(seen?.headers.get('accept')).toContain('text/event-stream')
})

test('Anthropic Messages SSE extracts text deltas and ignores thinking blocks and trailing DONE', async () => {
  const sse = [
    {
      type: 'message_start',
      message: { id: 'msg', type: 'message', role: 'assistant', content: [] }
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'thinking_delta', thinking: '私有思考' }
    },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    {
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'text_delta', text: 'Hello ' }
    },
    {
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'text_delta', text: 'world.' }
    },
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    { type: 'message_stop' }
  ]
    .map(anthropicEvent)
    .concat(['data: [DONE]\n\n'])
    .join('')
  let seen: { url: string; headers: Headers; body: Record<string, unknown> } | undefined
  const { result } = await run('anthropic', async (url, init) => {
    seen = {
      url,
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>
    }
    return streamResponse(byteChunks(sse))
  })

  expect(result).toBe('Hello world.')
  expect(seen?.url).toBe('https://kernex.example.test/v1/messages')
  expect(seen?.headers.get('x-api-key')).toBe(KEY)
  expect(seen?.headers.get('anthropic-version')).toBe('2023-06-01')
  expect(seen?.body.stream).toBe(true)
  expect(seen?.body.max_tokens).toBe(8192)
})

test('Responses API SSE reads output_text deltas and completed response output', async () => {
  const sse = [
    { type: 'response.created', response: { id: 'resp', status: 'in_progress' } },
    { type: 'response.output_text.delta', delta: 'Bonjour' },
    { type: 'response.reasoning_summary_text.delta', delta: 'hidden' },
    { type: 'response.output_text.done', text: 'Bonjour' },
    {
      type: 'response.completed',
      response: {
        status: 'completed',
        output: [
          { type: 'reasoning', summary: [] },
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'Bonjour' }]
          }
        ]
      }
    }
  ]
    .map(anthropicEvent)
    .join('')
  let seenUrl = ''
  const { result } = await run('responses', async (url) => {
    seenUrl = url
    return streamResponse(byteChunks(sse))
  })

  expect(result).toBe('Bonjour')
  expect(seenUrl).toBe('https://kernex.example.test/v1/responses')
})

test('flushes a final SSE event that has no trailing newline at end of stream', async () => {
  const sse = [
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta: { content: 'Tail' }, finish_reason: null }]
    })}\n\n`,
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
    })}\n\n`,
    'data: [DONE]'
  ].join('')
  const { result } = await run('openai-compatible', async () => streamResponse(sse))
  expect(result).toBe('Tail')
})

test('non-streaming JSON fallback supports OpenAI and Anthropic payloads even when mislabelled', async () => {
  const openai = await run('openai-compatible', async () =>
    streamResponse(
      JSON.stringify({
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              reasoning_content: 'hidden',
              content: 'Translated by fallback.'
            },
            finish_reason: 'stop'
          }
        ]
      }),
      'application/json'
    )
  )
  expect(openai.result).toBe('Translated by fallback.')

  const anthropic = await run('anthropic', async () =>
    streamResponse(
      JSON.stringify({
        id: 'msg',
        type: 'message',
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'hidden' },
          { type: 'text', text: 'Traduction.' }
        ]
      }),
      'application/json'
    )
  )
  expect(anthropic.result).toBe('Traduction.')

  const mislabelled = await run('openai-compatible', async () =>
    streamResponse(
      JSON.stringify({
        choices: [{ index: 0, message: { content: 'Mislabelled SSE header.' } }]
      }),
      'text/event-stream'
    )
  )
  expect(mislabelled.result).toBe('Mislabelled SSE header.')

  const nullable = await run('openai-compatible', async () =>
    streamResponse(
      JSON.stringify({
        choices: [
          {
            index: null,
            message: {
              role: 'assistant',
              content: 'Nullable JSON.',
              reasoning_content: null,
              refusal: null,
              tool_calls: null
            },
            finish_reason: null
          }
        ]
      }),
      'application/json'
    )
  )
  expect(nullable.result).toBe('Nullable JSON.')
})

test('tolerates nullable OpenAI relay fields and usage chunks from DeepSeek / Kernex', async () => {
  const sse = [
    `data: ${JSON.stringify({ choices: null })}\n\n`,
    `data: ${JSON.stringify({
      choices: [
        {
          index: null,
          delta: {
            role: 'assistant',
            content: null,
            reasoning_content: null,
            reasoning: null,
            refusal: null,
            tool_calls: null
          },
          finish_reason: null
        }
      ]
    })}\n\n`,
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta: null, message: null, finish_reason: null }]
    })}\n\n`,
    `data: ${JSON.stringify({
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            reasoning_content: 'hidden',
            refusal: null,
            tool_calls: null
          },
          delta: null,
          finish_reason: null
        }
      ]
    })}\n\n`,
    `data: ${JSON.stringify({
      choices: [
        {
          index: 0,
          delta: {
            content: 'Nullable relay ok.',
            reasoning_content: null,
            tool_calls: null,
            refusal: null
          },
          finish_reason: null
        }
      ]
    })}\n\n`,
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta: { content: null }, finish_reason: 'stop' }]
    })}\n\n`,
    'data: [DONE]\n\n'
  ].join('')
  const { result } = await run('openai-compatible', async () => streamResponse(byteChunks(sse)))
  expect(result).toBe('Nullable relay ok.')
})

test('tolerates nullable Anthropic relay fields', async () => {
  const sse = [
    { type: 'message_start', message: null },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: null } },
    { type: 'content_block_delta', index: 0, delta: null },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: null } },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'Anthropic relay ok.' }
    },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: null },
    { type: 'message_delta', delta: { stop_reason: null } },
    { type: 'message_stop' }
  ]
    .map(anthropicEvent)
    .join('')
  const { result } = await run('anthropic', async () => streamResponse(byteChunks(sse)))
  expect(result).toBe('Anthropic relay ok.')
})

test('rejects oversized non-streaming JSON before parsing it', async () => {
  const chunkSize = 200_000
  let remaining = 6
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (remaining === 0) {
        controller.close()
        return
      }
      const piece = remaining === 6 ? `{${'a'.repeat(chunkSize - 1)}` : 'a'.repeat(chunkSize)
      controller.enqueue(ENCODER.encode(piece))
      remaining--
    }
  })
  const response = new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  })
  await expect(run('openai-compatible', async () => response)).rejects.toThrow('响应超过上限')
})

test('reader cancel failures do not mask the primary translation error', async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(ENCODER.encode('data: {not-json}\n\n'))
    },
    cancel() {
      return Promise.reject(new Error('cancel failed'))
    }
  })
  const response = new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  })
  await expect(run('openai-compatible', async () => response)).rejects.toThrow('无法解析的流事件')
})

test('invalid responses fall back with a diagnostic error and never expose the API key', async () => {
  const attempt = (response: Response, protocol: TranslationProtocol = 'openai-compatible') =>
    run(protocol, async () => response)

  await expect(
    attempt(new Response('', { headers: { 'Content-Type': 'text/event-stream' } }))
  ).rejects.toThrow('未返回响应内容')

  await expect(
    attempt(
      streamResponse(
        'data: {"choices":[{"index":0,"delta":{"reasoning_content":"only reasoning"},"finish_reason":null}]}\n\n' +
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n' +
          'data: [DONE]\n\n'
      )
    )
  ).rejects.toThrow('未返回译文正文')

  await expect(attempt(streamResponse('data: {not-json}\n\n'))).rejects.toThrow('无法解析的流事件')

  await expect(
    attempt(
      streamResponse(
        'data: {"choices":[{"index":0,"delta":{"content":"Half"},"finish_reason":"stop"}]}\n\n'
      )
    )
  ).rejects.toThrow('提前结束')

  await expect(
    attempt(
      streamResponse(
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"id":"t"}]},"finish_reason":null}]}\n\n'
      )
    )
  ).rejects.toThrow('非正文内容')

  await expect(attempt(streamResponse('{bad', 'application/json'))).rejects.toThrow('JSON 无法解析')

  const failure: unknown = await attempt(
    streamResponse(
      JSON.stringify({ error: { message: `Invalid API key provided: ${KEY}` } }),
      'application/json'
    )
  ).then(
    () => undefined,
    (error: unknown) => error
  )
  expect(failure).toBeInstanceOf(Error)
  const message = failure instanceof Error ? failure.message : ''
  expect(message).toContain('翻译 API 返回错误')
  expect(message).not.toContain(KEY)
  expect(message).toContain('[已隐藏]')
})

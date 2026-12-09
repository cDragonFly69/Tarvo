import { describe, expect, it } from 'vitest'
import { readModelStream } from './model-stream-read'
import type { JsonObject, ModelDelta, ModelProtocol } from './model-protocol-types'

function stream(events: (JsonObject | string)[], separator = '\n\n'): Response {
  const bytes = new TextEncoder().encode(
    events
      .map(
        (event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}${separator}`
      )
      .join('')
  )
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 3) {
          controller.enqueue(bytes.slice(i, i + 3))
        }
        controller.close()
      }
    }),
    { headers: { 'content-type': 'text/event-stream' } }
  )
}

async function collect(response: Response, protocol: ModelProtocol): Promise<ModelDelta[]> {
  const output: ModelDelta[] = []
  for await (const delta of readModelStream(response, protocol)) {
    output.push(delta)
  }
  return output
}

describe('model stream terminal state', () => {
  it('consumes a completion queued by the final CR at EOF and split UTF-8 text', async () => {
    expect(
      await collect(
        stream(
          [
            { choices: [{ index: 0, delta: { content: '你好' }, finish_reason: null }] },
            { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
            {
              choices: [],
              usage: {
                prompt_tokens: 7,
                completion_tokens: 2,
                prompt_tokens_details: { cached_tokens: 3 }
              }
            },
            '[DONE]'
          ],
          '\r\r'
        ),
        'chat-completions'
      )
    ).toEqual([
      { kind: 'text', text: '你好' },
      { kind: 'usage', usage: { input: 7, output: 2, cached: 3 } },
      { kind: 'finish', reason: 'stop' }
    ])
  })

  it('requires both the chat finish reason and the terminal marker', async () => {
    await expect(
      collect(
        stream([{ choices: [{ delta: { content: 'partial' }, finish_reason: 'stop' }] }]),
        'chat-completions'
      )
    ).rejects.toThrow('completion event')
    await expect(collect(stream(['[DONE]']), 'chat-completions')).rejects.toThrow('finish reason')
    await expect(
      collect(
        stream([
          { choices: [{ delta: {}, finish_reason: 'stop' }] },
          '[DONE]',
          { choices: [{ delta: { content: 'late' } }] }
        ]),
        'chat-completions'
      )
    ).rejects.toThrow('after')
  })

  it('allows Messages usage deltas without a stop_reason and merges cache accounting', async () => {
    const events = [
      {
        type: 'message_start',
        message: {
          usage: {
            input_tokens: 5,
            output_tokens: 0,
            cache_read_input_tokens: 7,
            cache_creation_input_tokens: 3
          }
        }
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: null }, usage: { output_tokens: 1 } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' }
    ]
    const deltas = await collect(stream(events), 'anthropic')
    expect(deltas.at(-2)).toEqual({
      kind: 'usage',
      usage: { input: 15, output: 2, cached: 7, cacheCreation: 3 }
    })
    expect(deltas.at(-1)).toEqual({ kind: 'finish', reason: 'stop' })
    await expect(collect(stream(events.slice(0, -1)), 'anthropic')).rejects.toThrow(
      'completion event'
    )
    await expect(
      collect(stream(events.filter((event) => event.type !== 'content_block_stop')), 'anthropic')
    ).rejects.toThrow('unfinished content')
  })

  it.each([undefined, 'FINISH_REASON_UNSPECIFIED'])(
    'rejects truncated Gemini SSE with finish reason %s without emitting a finish',
    async (finishReason) => {
      const response = stream([
        {
          candidates: [
            {
              content: { parts: [{ text: '半条回复' }] },
              ...(finishReason === undefined ? {} : { finishReason })
            }
          ]
        },
        { usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 1 } }
      ])
      const observed: ModelDelta[] = []
      const consume = async () => {
        for await (const delta of readModelStream(response, 'gemini')) {
          observed.push(delta)
        }
      }
      await expect(consume()).rejects.toMatchObject({
        status: 502,
        message: 'The Gemini model stream ended without a finish reason.'
      })
      expect(observed).toEqual([
        { kind: 'text', text: '半条回复' },
        { kind: 'usage', usage: { input: 6, output: 1, cached: 0 } }
      ])
    }
  )

  it('accepts an explicit Gemini stop followed by a separate usage event', async () => {
    const response = stream([
      {
        candidates: [
          {
            content: { parts: [{ text: '完整回复' }] },
            finishReason: 'STOP'
          }
        ]
      },
      { usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 3 } }
    ])
    expect(await collect(response, 'gemini')).toEqual([
      { kind: 'text', text: '完整回复' },
      { kind: 'usage', usage: { input: 6, output: 3, cached: 0 } },
      { kind: 'finish', reason: 'stop' }
    ])
  })

  it('keeps the complete Gemini JSON response fallback when no finish reason is present', async () => {
    const response = Response.json({
      candidates: [{ content: { parts: [{ text: '完整 JSON' }] } }]
    })
    expect(await collect(response, 'gemini')).toEqual([
      { kind: 'text', text: '完整 JSON' },
      { kind: 'finish', reason: 'stop' }
    ])
  })

  it('maps explicit output limits and propagates upstream failure', async () => {
    expect(
      await collect(
        stream([
          {
            type: 'response.incomplete',
            response: {
              status: 'incomplete',
              output: [],
              incomplete_details: { reason: 'max_output_tokens' },
              usage: { input_tokens: 1, output_tokens: 3 }
            }
          }
        ]),
        'responses'
      )
    ).toEqual([
      { kind: 'usage', usage: { input: 1, output: 3, cached: 0 } },
      { kind: 'finish', reason: 'length' }
    ])
    await expect(
      collect(
        stream([
          { type: 'response.failed', response: { error: { message: 'provider overloaded' } } }
        ]),
        'responses'
      )
    ).rejects.toThrow('provider overloaded')
    await expect(
      collect(
        stream([
          { type: 'response.audio.delta', output_index: 0, delta: 'audio' },
          { type: 'response.completed', response: { status: 'completed', output: [] } }
        ]),
        'responses'
      )
    ).rejects.toThrow()
  })

  it('rejects Responses completion that changes streamed content or omits an item', async () => {
    const item = { id: 'm1', type: 'message', role: 'assistant', content: [] }
    const prefix = [
      { type: 'response.output_item.added', output_index: 0, item },
      {
        type: 'response.output_text.delta',
        output_index: 0,
        item_id: 'm1',
        content_index: 0,
        delta: 'original'
      }
    ]
    await expect(
      collect(
        stream([
          ...prefix,
          {
            type: 'response.completed',
            response: {
              status: 'completed',
              output: [{ ...item, content: [{ type: 'output_text', text: 'changed' }] }]
            }
          }
        ]),
        'responses'
      )
    ).rejects.toThrow('differs')
    await expect(
      collect(
        stream([
          ...prefix,
          { type: 'response.completed', response: { status: 'completed', output: [] } }
        ]),
        'responses'
      )
    ).rejects.toThrow('omitted')
  })

  it('reads full JSON responses with reasoning and rejects unknown output blocks', async () => {
    expect(
      await collect(
        Response.json({
          choices: [
            { message: { content: 'ok', reasoning_content: 'plan' }, finish_reason: 'stop' }
          ],
          usage: { prompt_tokens: 8, completion_tokens: 1 }
        }),
        'chat-completions'
      )
    ).toEqual([
      { kind: 'text', text: 'ok' },
      { kind: 'reasoning', text: 'plan' },
      { kind: 'usage', usage: { input: 8, output: 1, cached: 0 } },
      { kind: 'finish', reason: 'stop' }
    ])
    await expect(
      collect(
        Response.json({ status: 'completed', output: [{ type: 'web_search_call' }] }),
        'responses'
      )
    ).rejects.toThrow('web_search_call')
    await expect(
      collect(Response.json({ error: { message: 'quota exceeded' } }), 'responses')
    ).rejects.toThrow('quota exceeded')
  })
})

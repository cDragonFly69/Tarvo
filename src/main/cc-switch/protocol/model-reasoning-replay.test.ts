import { describe, expect, it } from 'vitest'
import { readModelRequest } from './model-request-read'
import { writeModelRequest } from './model-request-write'
import { readModelStream } from './model-stream-read'
import { ModelStreamWriter } from './model-stream-write'
import {
  MODEL_REPLAY_TOKEN_PREFIX,
  protocolArray,
  protocolObject,
  type JsonObject,
  type ModelReasoningReplay
} from './model-protocol-types'

async function translate(
  response: Response,
  upstream: 'anthropic' | 'responses',
  downstream: 'anthropic' | 'responses'
) {
  const state = new Map<string, ModelReasoningReplay>()
  const request = readModelRequest(
    downstream === 'anthropic' ? { model: 'm', messages: [] } : { model: 'm', input: [] },
    downstream
  )
  const events: JsonObject[] = []
  const writer = new ModelStreamWriter(
    request,
    downstream,
    (_type, payload) => events.push(payload),
    (token, replay) => state.set(token, replay)
  )
  writer.start()
  for await (const delta of readModelStream(response, upstream)) {
    writer.consume(delta)
  }
  return { result: writer.complete(), state, events }
}

describe('scoped reasoning replay', () => {
  it('restores the exact Anthropic signed thinking block through a Responses history token', async () => {
    const thinking = {
      type: 'thinking',
      thinking: 'Inspect the file',
      signature: 'provider-signed-block'
    }
    const { result, state, events } = await translate(
      Response.json({ content: [thinking], stop_reason: 'end_turn' }),
      'anthropic',
      'responses'
    )
    const items = protocolArray(result.output).map(protocolObject)
    expect(items[0]).toMatchObject({
      id: expect.stringMatching(/^tavro_replay_/),
      type: 'reasoning',
      summary: [{ type: 'summary_text', text: 'Inspect the file' }]
    })
    expect(events.find((event) => event.type === 'response.output_item.added')?.item).toMatchObject(
      { id: items[0]!.id }
    )
    expect(JSON.stringify(result)).not.toContain('provider-signed-block')
    const restored = readModelRequest({ model: 'm', input: items }, 'responses', (token) =>
      state.get(token)
    )
    expect(writeModelRequest(restored, 'anthropic').messages).toEqual([
      { role: 'assistant', content: [thinking] }
    ])
    expect(() =>
      readModelRequest({ model: 'm', input: items }, 'responses', () => undefined)
    ).toThrow('unavailable')
  })

  it('restores exact Responses encrypted state through Claude signature tokens without inventing ciphertext', async () => {
    const item = {
      id: 'rs_original',
      type: 'reasoning',
      summary: [{ type: 'summary_text', text: 'Plan' }],
      encrypted_content: 'opaque-provider-state'
    }
    const { result, state, events } = await translate(
      Response.json({ status: 'completed', output: [item] }),
      'responses',
      'anthropic'
    )
    expect(result.content).toMatchObject([
      { type: 'thinking', thinking: 'Plan', signature: expect.stringMatching(/^tavro_replay_/) }
    ])
    expect(
      events.find((event) => event.delta && protocolObject(event.delta).type === 'signature_delta')
        ?.delta
    ).toMatchObject({ signature: expect.stringMatching(/^tavro_replay_/) })
    const request = readModelRequest(
      { model: 'm', messages: [{ role: 'assistant', content: result.content }] },
      'anthropic',
      (token) => state.get(token)
    )
    expect(writeModelRequest(request, 'responses').input).toEqual([item])
    const plain = readModelRequest(
      {
        model: 'm',
        messages: [
          {
            role: 'assistant',
            content: [{ type: 'thinking', thinking: 'Only text', signature: 'short' }]
          }
        ]
      },
      'anthropic'
    )
    expect(JSON.stringify(writeModelRequest(plain, 'responses'))).not.toContain(
      '"encrypted_content"'
    )
  })

  it('preserves encrypted-only state and authentic streamed signature fragments', async () => {
    const encrypted = {
      id: 'rs_hidden',
      type: 'reasoning',
      summary: [],
      encrypted_content: 'opaque-only'
    }
    const { result, state } = await translate(
      Response.json({ status: 'completed', output: [encrypted] }),
      'responses',
      'anthropic'
    )
    const request = readModelRequest(
      { model: 'm', messages: [{ role: 'assistant', content: result.content }] },
      'anthropic',
      (token) => state.get(token)
    )
    expect(writeModelRequest(request, 'responses').input).toEqual([encrypted])
    const events = [
      { type: 'message_start', message: { usage: { input_tokens: 1, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'Plan' }
      },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'signature_delta', signature: 'first-' }
      },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'signature_delta', signature: 'last' }
      },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' }
    ]
    const streamed = await translate(
      new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
        headers: { 'content-type': 'text/event-stream' }
      }),
      'anthropic',
      'responses'
    )
    expect([...streamed.state.values()]).toEqual([
      { protocol: 'anthropic', thinking: 'Plan', signature: 'first-last' }
    ])
  })

  it('records summaries explicitly and rejects missing or invalid stored state', async () => {
    const { state } = await translate(
      Response.json({
        status: 'completed',
        output: [{ type: 'reasoning', summary: [{ type: 'summary_text', text: 'Summary' }] }]
      }),
      'responses',
      'anthropic'
    )
    expect([...state.values()]).toEqual([{ protocol: 'summary', text: 'Summary' }])
    expect(() =>
      readModelRequest(
        {
          model: 'm',
          input: [{ type: 'reasoning', id: `${MODEL_REPLAY_TOKEN_PREFIX}missing`, summary: [] }]
        },
        'responses'
      )
    ).toThrow('unavailable')
    expect(() =>
      readModelRequest(
        {
          model: 'm',
          input: [{ type: 'reasoning', id: `${MODEL_REPLAY_TOKEN_PREFIX}bad`, summary: [] }]
        },
        'responses',
        () => ({ protocol: 'responses', item: { type: 'reasoning' } })
      )
    ).toThrow()
  })
})

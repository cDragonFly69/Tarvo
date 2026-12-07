import { describe, expect, it } from 'vitest'
import { readModelRequest } from './model-request-read'
import { writeModelRequest } from './model-request-write'
import { readModelStream } from './model-stream-read'
import { ModelStreamWriter } from './model-stream-write'
import type { JsonObject, ModelDelta, ModelProtocol } from './model-protocol-types'

async function roundTrip(
  upstream: Response,
  protocol: ModelProtocol,
  input: JsonObject,
  native: 'anthropic' | 'responses'
) {
  const request = readModelRequest(input, native)
  const events: JsonObject[] = []
  const writer = new ModelStreamWriter(request, native, (_event, payload) => events.push(payload))
  writer.start()
  for await (const delta of readModelStream(upstream, protocol)) {
    writer.consume(delta)
  }
  const result = writer.complete()
  const replay: ModelDelta[] = []
  const stream = new Response(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } }
  )
  for await (const delta of readModelStream(stream, native)) {
    replay.push(delta)
  }
  return { result, events, replay }
}

describe('native tool protocol round trips', () => {
  it('returns a namespaced custom tool to Codex and emits complete text, reasoning and argument lifecycles', async () => {
    const { result, events, replay } = await roundTrip(
      Response.json({
        choices: [
          {
            message: {
              content: 'Editing now',
              reasoning_content: 'Use the patch tool',
              tool_calls: [
                {
                  id: 'c1',
                  type: 'function',
                  function: { name: 'editor__patch', arguments: '{"input":"PATCH\\nline"}' }
                },
                {
                  id: 'c2',
                  type: 'function',
                  function: { name: 'editor__read', arguments: '{"path":"a.ts"}' }
                }
              ]
            },
            finish_reason: 'tool_calls'
          }
        ],
        usage: { prompt_tokens: 13, completion_tokens: 4 }
      }),
      'chat-completions',
      {
        model: 'selected-deepseek',
        input: [],
        tools: [
          {
            type: 'namespace',
            name: 'editor',
            tools: [
              { type: 'custom', name: 'patch' },
              { type: 'function', name: 'read', parameters: { type: 'object' } }
            ]
          }
        ]
      },
      'responses'
    )
    expect(result).toMatchObject({
      model: 'selected-deepseek',
      status: 'completed',
      usage: { input_tokens: 13, output_tokens: 4 },
      output: [
        { type: 'message', content: [{ type: 'output_text', text: 'Editing now' }] },
        { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Use the patch tool' }] },
        {
          type: 'custom_tool_call',
          namespace: 'editor',
          name: 'patch',
          call_id: 'c1',
          input: 'PATCH\nline'
        },
        {
          type: 'function_call',
          namespace: 'editor',
          name: 'read',
          call_id: 'c2',
          arguments: '{"path":"a.ts"}'
        }
      ]
    })
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        'response.output_text.done',
        'response.content_part.done',
        'response.reasoning_summary_text.done',
        'response.reasoning_summary_part.done',
        'response.function_call_arguments.done',
        'response.custom_tool_call_input.done',
        'response.completed'
      ])
    )
    expect(replay.filter((delta) => delta.kind === 'tool')).toEqual(
      expect.arrayContaining([
        {
          kind: 'tool',
          index: 2,
          id: 'c1',
          name: 'patch',
          namespace: 'editor',
          arguments: '',
          custom: true
        },
        { kind: 'tool', index: 2, arguments: 'PATCH\nline', custom: true },
        { kind: 'tool', index: 3, arguments: '{"path":"a.ts"}' }
      ])
    )
    expect(events.map((event) => event.sequence_number)).toEqual(
      events.map((_event, index) => index)
    )
  })

  it('keeps Claude reasoning and function inputs available for the next provider round without fake signatures', async () => {
    const body = {
      model: 'chosen',
      messages: [{ role: 'user', content: 'inspect' }],
      tools: [{ name: 'read', input_schema: { type: 'object' } }]
    }
    const { result, replay } = await roundTrip(
      Response.json({
        status: 'completed',
        output: [
          {
            id: 'r1',
            type: 'reasoning',
            summary: [{ type: 'summary_text', text: 'Inspect first' }]
          },
          {
            id: 'f1',
            type: 'function_call',
            name: 'read',
            call_id: 'c1',
            arguments: '{"path":"a.ts"}'
          }
        ],
        usage: { input_tokens: 12, output_tokens: 8, input_tokens_details: { cached_tokens: 3 } }
      }),
      'responses',
      body,
      'anthropic'
    )
    expect(result).toMatchObject({
      model: 'chosen',
      stop_reason: 'tool_use',
      usage: { input_tokens: 9, cache_read_input_tokens: 3, output_tokens: 8 },
      content: [
        { type: 'thinking', thinking: 'Inspect first' },
        { type: 'tool_use', id: 'c1', name: 'read', input: { path: 'a.ts' } }
      ]
    })
    expect(JSON.stringify(result)).not.toContain('signature')
    expect(replay.at(-1)).toEqual({ kind: 'finish', reason: 'tool_calls' })
    const next = readModelRequest(
      {
        ...body,
        messages: [
          ...body.messages,
          { role: 'assistant', content: result.content },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'ok' }] }
        ]
      },
      'anthropic'
    )
    expect(writeModelRequest(next, 'chat-completions').messages).toMatchObject([
      { role: 'user' },
      {
        role: 'assistant',
        reasoning_content: 'Inspect first',
        tool_calls: [{ id: 'c1', function: { arguments: '{"path":"a.ts"}' } }]
      },
      { role: 'tool', tool_call_id: 'c1', content: 'ok' }
    ])
  })

  it('preserves native custom input, empty function objects, and argument streaming', async () => {
    const { result } = await roundTrip(
      Response.json({
        status: 'completed',
        output: [
          {
            id: 'c1',
            type: 'custom_tool_call',
            call_id: 'call-custom',
            name: 'patch',
            input: 'literal text'
          }
        ]
      }),
      'responses',
      { model: 'm', input: [], tools: [{ type: 'custom', name: 'patch' }] },
      'responses'
    )
    expect(result.output).toMatchObject([{ type: 'custom_tool_call', input: 'literal text' }])
    const anthropic = [
      { type: 'message_start', message: { usage: { input_tokens: 2, output_tokens: 0 } } },
      {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'tool_use', id: 'c2', name: 'run', input: {} }
      },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 1 } },
      { type: 'message_stop' }
    ]
    const upstream = new Response(
      anthropic.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
      { headers: { 'content-type': 'text/event-stream' } }
    )
    const empty = await roundTrip(
      upstream,
      'anthropic',
      {
        model: 'm',
        input: [],
        tools: [{ type: 'function', name: 'run', parameters: { type: 'object' } }]
      },
      'responses'
    )
    expect(empty.result.output).toMatchObject([
      { type: 'function_call', call_id: 'c2', arguments: '{}' }
    ])
  })

  it('fails malformed, unoffered or changing tool calls before emitting success', () => {
    const request = readModelRequest(
      {
        model: 'm',
        input: [],
        tools: [{ type: 'function', name: 'run', parameters: { type: 'object' } }]
      },
      'responses'
    )
    for (const args of ['{', '[]', 'null']) {
      const events: JsonObject[] = []
      const writer = new ModelStreamWriter(request, 'responses', (_event, payload) =>
        events.push(payload)
      )
      writer.start()
      writer.consume({ kind: 'tool', index: 0, id: 'c', name: 'run', arguments: args })
      writer.consume({ kind: 'finish', reason: 'tool_calls' })
      expect(() => writer.complete()).toThrow()
      expect(events.some((event) => event.type === 'response.completed')).toBe(false)
    }
    const writer = new ModelStreamWriter(request, 'responses', () => {})
    writer.start()
    expect(() => writer.consume({ kind: 'tool', index: 0, arguments: '{}' })).toThrow('before')
    expect(() => writer.consume({ kind: 'tool', index: 0, id: 'c', name: 'unknown' })).toThrow(
      'not offered'
    )
    writer.consume({ kind: 'tool', index: 0, id: 'c', name: 'run', arguments: '{}' })
    expect(() => writer.consume({ kind: 'tool', index: 0, id: 'other' })).toThrow('identity')
  })
})

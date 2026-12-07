import { describe, expect, it } from 'vitest'
import { readModelRequest } from './model-request-read'
import { writeModelRequest } from './model-request-write'

describe('model request identity round trips', () => {
  it('accepts Claude CLI system and developer messages alongside the system field', () => {
    const request = readModelRequest(
      {
        model: 'm',
        system: 'System field',
        messages: [
          { role: 'system', content: 'CLI system message' },
          { role: 'developer', content: [{ type: 'text', text: 'CLI developer message' }] },
          { role: 'user', content: 'hello' }
        ]
      },
      'anthropic'
    )
    expect(writeModelRequest(request, 'chat-completions').messages).toEqual([
      { role: 'system', content: 'System field' },
      { role: 'system', content: 'CLI system message' },
      { role: 'system', content: 'CLI developer message' },
      { role: 'user', content: 'hello' }
    ])
  })
  it('preserves namespaced function/custom tools, grammar, choices and completed tool history', () => {
    const body = {
      model: 'selected-model',
      stream: true,
      instructions: 'Keep the selected model',
      tools: [
        {
          type: 'namespace',
          name: 'editor',
          description: 'Workspace editor',
          tools: [
            {
              type: 'function',
              name: 'read',
              parameters: { type: 'object', properties: { path: { type: 'string' } } }
            },
            {
              type: 'custom',
              name: 'patch',
              description: 'Apply a patch',
              format: { type: 'grammar', syntax: 'lark', definition: 'start: "PATCH"' }
            }
          ]
        }
      ],
      tool_choice: { type: 'custom', namespace: 'editor', name: 'patch' },
      input: [
        { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Inspect before editing' }] },
        {
          type: 'function_call',
          call_id: 'call-read',
          namespace: 'editor',
          name: 'read',
          arguments: '{"path":"a.ts"}'
        },
        { type: 'function_call_output', call_id: 'call-read', output: 'old contents' },
        {
          type: 'custom_tool_call',
          call_id: 'call-patch',
          namespace: 'editor',
          name: 'patch',
          input: 'PATCH'
        },
        { type: 'custom_tool_call_output', call_id: 'call-patch', output: 'applied' }
      ]
    }
    const request = readModelRequest(body, 'responses')
    const chat = writeModelRequest(request, 'chat-completions')
    expect(chat.model).toBe('selected-model')
    expect(chat.tool_choice).toEqual({ type: 'function', function: { name: 'editor__patch' } })
    expect(chat.tools).toMatchObject([
      { function: { name: 'editor__read' } },
      {
        function: {
          name: 'editor__patch',
          description: expect.stringContaining('start: "PATCH"'),
          parameters: {
            properties: { input: { type: 'string' } },
            required: ['input'],
            additionalProperties: false
          }
        }
      }
    ])
    expect(chat.messages).toMatchObject([
      { role: 'system' },
      {
        role: 'assistant',
        reasoning_content: 'Inspect before editing',
        tool_calls: [{ id: 'call-read', function: { name: 'editor__read' } }]
      },
      { role: 'tool', tool_call_id: 'call-read' },
      {
        role: 'assistant',
        tool_calls: [{ id: 'call-patch', function: { arguments: '{"input":"PATCH"}' } }]
      },
      { role: 'tool', tool_call_id: 'call-patch' }
    ])
    const responses = writeModelRequest(request, 'responses')
    expect(responses.tools).toEqual(body.tools)
    expect(responses.tool_choice).toEqual(body.tool_choice)
    expect(responses.input).toMatchObject([
      { role: 'system' },
      { type: 'reasoning' },
      {
        type: 'function_call',
        namespace: 'editor',
        name: 'read',
        call_id: 'call-read',
        arguments: '{"path":"a.ts"}'
      },
      { type: 'function_call_output', call_id: 'call-read' },
      {
        type: 'custom_tool_call',
        namespace: 'editor',
        name: 'patch',
        call_id: 'call-patch',
        input: 'PATCH'
      },
      { type: 'custom_tool_call_output', call_id: 'call-patch' }
    ])
    expect(readModelRequest(responses, 'responses').messages).toEqual(request.messages)
  })

  it('retains native tool IDs, error results, reasoning text, and user image content', () => {
    const request = readModelRequest(
      {
        model: 'deepseek',
        max_tokens: 8192,
        messages: [
          {
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'Need to inspect', signature: 'short' },
              { type: 'tool_use', id: 'tool-1', name: 'read', input: { path: 'a.ts' } }
            ]
          },
          {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'tool-1',
                is_error: true,
                content: 'missing file'
              },
              { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
              { type: 'text', text: 'Try this' }
            ]
          }
        ],
        tools: [{ name: 'read', input_schema: { type: 'object' } }]
      },
      'anthropic'
    )
    const chat = writeModelRequest(request, 'chat-completions')
    expect(chat.messages).toEqual([
      {
        role: 'assistant',
        content: '',
        reasoning_content: 'Need to inspect',
        tool_calls: [
          {
            id: 'tool-1',
            type: 'function',
            function: { name: 'read', arguments: '{"path":"a.ts"}' }
          }
        ]
      },
      {
        role: 'tool',
        tool_call_id: 'tool-1',
        content: '{"is_error":true,"content":"missing file"}'
      },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
          { type: 'text', text: 'Try this' }
        ]
      }
    ])
    expect(JSON.stringify(chat)).not.toContain('signature')
    expect(writeModelRequest(request, 'anthropic').messages).toMatchObject([
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Reasoning summary:\nNeed to inspect' },
          { type: 'tool_use', id: 'tool-1', input: { path: 'a.ts' } }
        ]
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tool-1', is_error: true },
          { type: 'image' },
          { type: 'text' }
        ]
      }
    ])
  })

  it('disambiguates flattening collisions and long names without changing original identities', () => {
    const body = {
      model: 'm',
      input: [],
      tools: [
        { type: 'function', name: 'a__b', parameters: { type: 'object' } },
        {
          type: 'namespace',
          name: 'a',
          tools: [{ type: 'function', name: 'b', parameters: { type: 'object' } }]
        },
        {
          type: 'namespace',
          name: 'x'.repeat(100),
          tools: [{ type: 'function', name: 'read', parameters: { type: 'object' } }]
        }
      ]
    }
    const request = readModelRequest(body, 'responses')
    expect(new Set(request.tools.map((tool) => tool.name)).size).toBe(3)
    expect(request.tools.every((tool) => /^[a-zA-Z0-9_-]{1,64}$/.test(tool.name))).toBe(true)
    expect(writeModelRequest(request, 'responses').tools).toEqual(body.tools)
  })

  it('recognizes additional_tools while rejecting ambiguous namespace-less choices', () => {
    const tools = ['editor', 'shell'].map((name) => ({
      type: 'namespace',
      name,
      tools: [{ type: 'function', name: 'run' }]
    }))
    expect(
      readModelRequest({ model: 'm', input: [{ type: 'additional_tools', tools }] }, 'responses')
        .tools
    ).toHaveLength(2)
    expect(() =>
      readModelRequest(
        { model: 'm', input: [], tools, tool_choice: { type: 'function', name: 'run' } },
        'responses'
      )
    ).toThrow('ambiguous')
  })

  it('rejects unsupported or malformed input instead of silently discarding it', () => {
    for (const input of [
      [{ role: 'user', content: [{ type: 'input_audio', audio: 'abc' }] }],
      [{ type: 'function_call', call_id: 'c', name: 'run', arguments: '[]' }],
      [{ type: 'reasoning', encrypted_content: 'opaque' }],
      [{ role: 'user', content: [{ type: 'input_image', image_url: 'file:///private/image.png' }] }]
    ]) {
      expect(() => readModelRequest({ model: 'm', input }, 'responses')).toThrow()
    }
    expect(() =>
      readModelRequest({ model: 'm', input: [], max_output_tokens: 1.5 }, 'responses')
    ).toThrow()
    expect(() => readModelRequest({ model: 'm', input: [], stream: 'true' }, 'responses')).toThrow()
    expect(() =>
      readModelRequest({ model: 'm', input: [], previous_response_id: 'r1' }, 'responses')
    ).toThrow()
  })
})

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import SyncDatabase from '../../sqlite/sync-database'
import { CcSwitchProtocolBridge } from '../cc-switch-protocol-bridge'
import { listCcSwitchProviders, resolveCcSwitchProvider } from '../cc-switch-provider'
import { fetchCcSwitchModelCatalog } from '../cc-switch-model-catalog'
import type { ModelDelta } from './model-protocol-types'
import { writeModelRequest } from './model-request-write'
import { readModelStream } from './model-stream-read'

test('writes Gemini generateContent request with sanitized tool schema and coalesced tool results', () => {
  const payload = writeModelRequest(
    {
      model: 'gemini-4-neon',
      stream: true,
      maxTokens: 2048,
      temperature: 0.2,
      effort: 'medium',
      choice: 'auto',
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'Be concise.' }] },
        { role: 'user', content: [{ type: 'text', text: 'Read file' }] },
        {
          role: 'assistant',
          content: [],
          calls: [{ id: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' }]
        },
        {
          role: 'tool',
          callId: 'call_1',
          content: [{ type: 'text', text: 'hello' }]
        }
      ],
      tools: [
        {
          name: 'read_file',
          description: 'Read a file',
          parameters: {
            $schema: 'http://json-schema.org/draft-07/schema#',
            type: 'object',
            additionalProperties: false,
            properties: { path: { type: ['string', 'null'] } },
            required: ['path']
          }
        }
      ]
    },
    'gemini'
  )

  expect(payload).toEqual({
    systemInstruction: { parts: [{ text: 'Be concise.' }] },
    contents: [
      { role: 'user', parts: [{ text: 'Read file' }] },
      { role: 'model', parts: [{ functionCall: { name: 'read_file', args: { path: 'a.ts' } } }] },
      {
        role: 'user',
        parts: [{ functionResponse: { name: 'read_file', response: { result: 'hello' } } }]
      }
    ],
    tools: [
      {
        functionDeclarations: [
          {
            name: 'read_file',
            description: 'Read a file',
            parameters: {
              type: 'object',
              properties: { path: { type: 'string', nullable: true } },
              required: ['path']
            }
          }
        ]
      }
    ],
    toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
    generationConfig: {
      maxOutputTokens: 2048,
      temperature: 0.2,
      thinkingConfig: { includeThoughts: true }
    }
  })
})

test('resolves local $defs/$ref cycles, nullable unions, and non-string enums for Gemini tool schemas', () => {
  const payload = writeModelRequest(
    {
      model: 'gemini-4-neon',
      stream: true,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Run tool' }] }],
      tools: [
        {
          name: 'complex_tool',
          description: 'Codex/MCP style schema',
          parameters: {
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            type: 'object',
            $defs: {
              Node: {
                type: 'object',
                properties: {
                  label: { type: 'string', pattern: '^[a-z]+$', format: 'uri' },
                  next: { anyOf: [{ $ref: '#/$defs/Node' }, { type: 'null' }] }
                },
                required: ['label', 'missing_field']
              }
            },
            properties: {
              root: { anyOf: [{ $ref: '#/$defs/Node' }, { type: 'null' }] },
              mode: { oneOf: [{ type: 'string', enum: ['fast', 'deep'] }, { type: 'null' }] },
              version: { type: 'integer', enum: [1, 2, 3], exclusiveMinimum: 0 },
              merged: {
                allOf: [
                  { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
                  { type: 'object', properties: { b: { type: 'boolean' } }, required: ['b'] }
                ]
              }
            },
            required: ['root', 'version']
          }
        }
      ]
    },
    'gemini'
  )

  const tools = payload.tools
  expect(Array.isArray(tools)).toBe(true)
  assert(Array.isArray(tools))
  const params: unknown = tools[0].functionDeclarations[0].parameters
  const serialized = JSON.stringify(params)
  expect(serialized).not.toContain('"$ref"')
  expect(serialized).not.toContain('"$defs"')
  expect(serialized).not.toContain('"oneOf"')
  expect(serialized).not.toContain('"allOf"')
  expect(serialized).not.toContain('"pattern"')
  expect(serialized).not.toContain('"exclusiveMinimum"')
  expect(serialized).not.toContain('"uri"')
  expect(params).toEqual({
    type: 'object',
    properties: {
      root: {
        type: 'object',
        nullable: true,
        properties: {
          label: { type: 'string' },
          next: { type: 'object', nullable: true }
        },
        required: ['label']
      },
      mode: {
        type: 'string',
        enum: ['fast', 'deep'],
        nullable: true
      },
      version: {
        type: 'integer'
      },
      merged: {
        type: 'object',
        properties: {
          a: { type: 'string' },
          b: { type: 'boolean' }
        },
        required: ['a', 'b']
      }
    },
    required: ['root', 'version']
  })
})

test('reads Gemini SSE stream with thoughts, text, tool calls, and usage without [DONE]', async () => {
  const sse = [
    `data: ${JSON.stringify({
      candidates: [{ content: { role: 'model', parts: [{ text: 'plan', thought: true }] } }]
    })}\n\n`,
    `data: ${JSON.stringify({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [{ text: 'answer' }, { functionCall: { name: 'lookup', args: { id: 1 } } }]
          },
          finishReason: 'STOP'
        }
      ],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 5,
        thoughtsTokenCount: 3,
        cachedContentTokenCount: 2
      }
    })}\n\n`
  ].join('')

  const response = new Response(sse, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' }
  })
  const deltas: ModelDelta[] = []
  for await (const delta of readModelStream(response, 'gemini')) {
    deltas.push(delta)
  }
  expect(deltas).toEqual([
    { kind: 'reasoning', text: 'plan' },
    { kind: 'text', text: 'answer' },
    { kind: 'tool', index: 0, id: 'gemini_call_0', name: 'lookup', arguments: '{"id":1}' },
    { kind: 'usage', usage: { input: 10, output: 8, cached: 2 } },
    { kind: 'finish', reason: 'tool_calls' }
  ])
})

test('lists, resolves, catalogs, and bridges CC Switch gemini providers through Anthropic protocol', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-cc-switch-gemini-'))
  const dbPath = join(root, 'cc-switch.db')
  const bridge = new CcSwitchProtocolBridge(() => ({
    fetch: async (input, init) => {
      const url = String(input)
      const headers = new Headers(init?.headers)
      expect(headers.get('x-goog-api-key')).toBe('synthetic-gemini-key')
      expect(headers.get('originator')).toBe('gemini_cli')
      if (url.endsWith('/v1beta/models')) {
        return new Response(
          JSON.stringify({
            models: [{ name: 'models/gemini-4-neon', displayName: 'Gemini 4 Neon' }]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
      expect(url).toBe(
        'https://gemini.synthetic.invalid/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse'
      )
      const sse = `data: ${JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: 'pong' }] },
            finishReason: 'STOP'
          }
        ],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1 }
      })}\n\n`
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    },
    proxySession: () => {
      throw new Error('proxySession not used in test')
    }
  }))
  try {
    const database = new SyncDatabase(dbPath)
    database.exec(`CREATE TABLE providers (
      id TEXT, app_type TEXT, name TEXT, is_current INTEGER, sort_index INTEGER,
      created_at INTEGER, settings_config TEXT, category TEXT, PRIMARY KEY(id, app_type)
    )`)
    const insert = database.prepare(
      'INSERT INTO providers(id, app_type, name, is_current, sort_index, created_at, settings_config, category) VALUES(?,?,?,?,?,?,?,?)'
    )
    insert.run(
      'g-official',
      'gemini',
      'Google Official',
      0,
      1,
      1,
      JSON.stringify({ env: {} }),
      'official'
    )
    insert.run(
      'g-custom',
      'gemini',
      'gemini-4-neon',
      1,
      2,
      2,
      JSON.stringify({
        env: {
          GOOGLE_GEMINI_BASE_URL: 'https://gemini.synthetic.invalid',
          GEMINI_API_KEY: 'synthetic-gemini-key',
          GEMINI_MODEL: 'gemini-4-neon',
          GEMINI_CLI_CUSTOM_HEADERS: '{"originator":"gemini_cli"}'
        }
      }),
      'custom'
    )
    database.close()

    const listed = listCcSwitchProviders('claude', dbPath)
    expect(listed.map((entry) => entry.name)).toEqual(['gemini-4-neon'])
    expect(listed[0]?.models).toEqual([
      { id: 'gemini-4-neon', label: 'gemini-4-neon', reasoningLevels: [], configured: true }
    ])

    const resolved = resolveCcSwitchProvider(
      { app: 'claude', providerId: listed[0]!.id, model: 'gemini-4-neon' },
      dbPath
    )
    expect(resolved.protocol).toBe('gemini')
    expect(resolved.customHeaders).toEqual({ originator: 'gemini_cli' })

    const catalog = await fetchCcSwitchModelCatalog(
      {
        app: 'claude',
        protocol: 'gemini',
        baseURL: resolved.baseURL,
        key: resolved.key,
        bearer: false,
        customHeaders: resolved.customHeaders,
        identity: resolved.identity
      },
      async (input, init) => {
        const headers = new Headers(init?.headers)
        expect(headers.get('x-goog-api-key')).toBe('synthetic-gemini-key')
        expect(headers.get('originator')).toBe('gemini_cli')
        expect(String(input)).toBe('https://gemini.synthetic.invalid/v1beta/models')
        return new Response(
          JSON.stringify({
            models: [{ name: 'models/gemini-4-neon', displayName: 'Gemini 4 Neon' }]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }
    )
    expect(catalog).toEqual([{ id: 'gemini-4-neon', label: 'Gemini 4 Neon', reasoningLevels: [] }])

    await bridge.start()
    const endpoint = bridge.register(resolved)
    const response = await fetch(`${endpoint.baseURL}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': endpoint.key
      },
      body: JSON.stringify({
        model: 'gemini-4-neon',
        max_tokens: 64,
        stream: true,
        messages: [{ role: 'user', content: 'ping' }]
      })
    })
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('event: message_start')
    expect(text).toContain('"text":"pong"')
    expect(text).toContain('event: message_stop')
  } finally {
    await bridge.close()
    await rm(root, { recursive: true, force: true })
  }
})

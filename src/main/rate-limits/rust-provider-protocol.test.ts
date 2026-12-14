import { describe, expect, test } from 'vitest'
import {
  decodeProviderResponseFrameViaRust,
  encodeProviderResponseFrameViaRust,
  normalizeProviderModelIdViaRust,
  normalizeProviderRequestParamsViaRust,
  parseCcSwitchModelCatalogPageViaRust,
  parseCodexModelCatalogPageViaRust
} from './rust-provider-protocol-client'
import { listCodexModelPages } from '../codex/structured/catalog/codex-structured-model-catalog'
import { ModelProtocolError, type ModelDelta } from '../cc-switch/protocol/model-protocol-types'
import { readModelStream } from '../cc-switch/protocol/model-stream-read'

describe('Domain 7.4 Rust provider protocol (real tavro-rust binary)', () => {
  test('normalizes model IDs and aliases across Antigravity, Claude, Codex, DeepSeek, and OpenCode', async () => {
    const [agyNum, agyLeveled, claude, codex, deepseek, opencode] = await Promise.all([
      normalizeProviderModelIdViaRust({ provider: 'antigravity', modelId: '1532' }),
      normalizeProviderModelIdViaRust({
        provider: 'antigravity',
        modelId: 'models/gemini-3.8-flash-high',
        effort: 'low'
      }),
      normalizeProviderModelIdViaRust({
        provider: 'claude',
        modelId: 'anthropic/Claude 4.6 Opus'
      }),
      normalizeProviderModelIdViaRust({
        provider: 'codex',
        modelId: '  openai/gpt-5.4\u0085 '
      }),
      normalizeProviderModelIdViaRust({
        provider: 'deepseek',
        modelId: 'deepseek/deepseek-v4-pro',
        officialDeepseekAnthropic: true
      }),
      normalizeProviderModelIdViaRust({
        provider: 'opencode',
        modelId: 'Anthropic/claude-sonnet-4-5'
      })
    ])

    expect(agyNum.canonicalId).toBe('gemini-4-neon')
    expect(agyLeveled).toMatchObject({
      providerPrefix: 'models',
      canonicalId: 'gemini-3.8-flash-high',
      familyId: 'gemini-3.8-flash',
      inferredEffort: 'high',
      launchModelId: 'gemini-3.8-flash',
      rateModel: 'gemini-3.8-flash'
    })
    expect(claude).toMatchObject({
      canonicalId: 'claude-opus-4-6',
      familyId: 'opus',
      providerPrefix: 'anthropic'
    })
    // BUG-006: preserve U+0085 NEL (JS String.prototype.trim semantics)
    expect(codex.canonicalId).toBe('gpt-5.4\u0085')
    expect(deepseek).toMatchObject({
      canonicalId: 'deepseek-v4-pro',
      defaultEfforts: ['low', 'high', 'max']
    })
    expect(opencode).toMatchObject({
      providerPrefix: 'anthropic',
      bareId: 'claude-sonnet-4-5',
      canonicalId: 'anthropic/claude-sonnet-4-5'
    })
  })

  test('normalizes request parameter matrix (Fast mode, serviceTiers, thinking effort)', async () => {
    const [codexFast, codexUnlisted, deepseekEffort, agyConflict] = await Promise.all([
      normalizeProviderRequestParamsViaRust({
        provider: 'codex',
        modelId: 'gpt-5.4',
        effort: 'minimal',
        supportedEfforts: ['low', 'high'],
        fastMode: true,
        modelServiceTiers: [{ value: 'priority', label: 'Fast' }],
        listedServiceTiers: ['priority', 'flex'],
        maxTokens: 4096,
        temperature: 0.7,
        topP: 0.95
      }),
      normalizeProviderRequestParamsViaRust({
        provider: 'codex',
        modelId: 'gpt-5.4-mini',
        effort: 'max',
        supportedEfforts: ['low', 'high'],
        serviceTier: 'priority',
        modelServiceTiers: [],
        listedServiceTiers: ['priority'],
        reportedServiceTier: 'priority'
      }),
      normalizeProviderRequestParamsViaRust({
        provider: 'deepseek',
        modelId: 'deepseek-flash',
        effort: 'medium',
        officialDeepseekAnthropic: true
      }),
      normalizeProviderRequestParamsViaRust({
        provider: 'antigravity',
        modelId: 'gemini-3.8-flash-high',
        effort: 'low',
        supportedEfforts: ['low', 'medium', 'high']
      })
    ])

    expect(codexFast).toMatchObject({
      effort: 'low',
      effortValid: true,
      effortAdjusted: true,
      serviceTier: 'priority',
      serviceTierAdjusted: false,
      fastMode: true,
      supportsFastMode: true
    })
    expect(codexUnlisted).toMatchObject({
      effort: 'high',
      effortAdjusted: true,
      serviceTier: 'default',
      serviceTierAdjusted: true,
      fastMode: false
    })
    expect(deepseekEffort).toMatchObject({
      effort: 'high',
      effortValid: true,
      effortAdjusted: true
    })
    expect(agyConflict).toMatchObject({
      modelId: 'gemini-3.8-flash-high',
      launchModelId: 'gemini-3.8-flash',
      effort: 'low',
      effortValid: true
    })
  })

  test('golden fixture encode/decode round-trips across all four wire protocols', async () => {
    const goldenDeltas: ModelDelta[] = [
      { kind: 'reasoning', text: 'Plan before acting' },
      { kind: 'text', text: 'Done.' },
      {
        kind: 'tool',
        index: 0,
        id: 'call_golden_1',
        name: 'read_file',
        arguments: '{"path":"README.md"}'
      },
      { kind: 'usage', usage: { input: 200, output: 50, cached: 40 } },
      { kind: 'finish', reason: 'tool_calls' }
    ]

    for (const protocol of ['chat-completions', 'responses', 'anthropic', 'gemini'] as const) {
      const encoded = await encodeProviderResponseFrameViaRust({
        protocol,
        model: 'golden-model',
        responseId: 'resp_1',
        deltas: goldenDeltas
      })
      const decoded = await decodeProviderResponseFrameViaRust({
        protocol,
        payload: encoded.payload
      })
      expect(decoded.protocol).toBe(protocol)
      expect(decoded.deltas).toEqual(
        expect.arrayContaining([
          { kind: 'reasoning', text: 'Plan before acting' },
          { kind: 'text', text: 'Done.' },
          expect.objectContaining({
            kind: 'tool',
            id: 'call_golden_1',
            name: 'read_file',
            arguments: '{"path":"README.md"}'
          }),
          { kind: 'usage', usage: { input: 200, output: 50, cached: 40 } },
          { kind: 'finish', reason: 'tool_calls' }
        ])
      )
    }
  })

  test('production entrypoints decode Codex model pages and JSON responses through Rust', async () => {
    const codexPages = await listCodexModelPages(async (params) => {
      if (!params.cursor) {
        return {
          data: [
            {
              model: 'gpt-5.4',
              displayName: 'GPT-5.4',
              isDefault: true,
              defaultReasoningEffort: 'high',
              supportedReasoningEfforts: [
                { reasoningEffort: 'low', description: 'Quick' },
                { reasoningEffort: 'xhigh', description: 'Thorough' }
              ],
              serviceTiers: [{ id: 'priority', name: 'Fast' }]
            },
            { model: 'internal-hidden', hidden: true }
          ],
          nextCursor: 'p2'
        }
      }
      return {
        data: [
          { model: 'gpt-5.4-mini', displayName: 'GPT-5.4 Mini', additionalSpeedTiers: ['fast'] }
        ],
        nextCursor: null
      }
    })

    expect(codexPages.complete).toBe(true)
    expect(codexPages.models.map((m) => m.id)).toEqual(['gpt-5.4', 'gpt-5.4-mini'])
    expect(codexPages.models[0]?.supportsFastMode).toBe(true)
    expect(codexPages.models[1]?.supportsFastMode).toBe(true)

    const deltas: ModelDelta[] = []
    for await (const delta of readModelStream(
      Response.json({
        choices: [{ message: { content: 'Hello from Rust codec' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5 }
      }),
      'chat-completions'
    )) {
      deltas.push(delta)
    }
    expect(deltas).toEqual([
      { kind: 'text', text: 'Hello from Rust codec' },
      { kind: 'usage', usage: { input: 10, output: 5, cached: 0 } },
      { kind: 'finish', reason: 'stop' }
    ])

    const refused = await decodeProviderResponseFrameViaRust({
      protocol: 'chat-completions',
      payload: {
        choices: [{ message: { refusal: 'Refused' }, finish_reason: 'stop' }]
      }
    }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(ModelProtocolError)
    expect((refused as ModelProtocolError).status).toBe(422)
  })

  test('rejects sensitive credential fields and fails explicitly when tavro-rust binary is missing', async () => {
    await expect(
      normalizeProviderModelIdViaRust({
        provider: 'codex',
        modelId: 'gpt-5.4',
        // @ts-expect-error testing runtime sensitive key guard
        apiKey: 'sk-secret-must-be-rejected'
      })
    ).rejects.toThrow(/sensitive credential field rejected/i)

    await expect(
      parseCodexModelCatalogPageViaRust(
        { data: [] },
        { executable: '/nonexistent/path/to/tavro-rust-missing' }
      )
    ).rejects.toThrow(/ENOENT|not found|exited/i)

    await expect(
      parseCcSwitchModelCatalogPageViaRust(
        { protocol: 'anthropic', payload: { data: [] } },
        { executable: '/nonexistent/path/to/tavro-rust-missing' }
      )
    ).rejects.toThrow(/ENOENT|not found|exited/i)
  })
})

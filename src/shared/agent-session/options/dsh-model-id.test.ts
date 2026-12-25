import { describe, expect, it } from 'vitest'
import {
  formatDshTupleModelId,
  formatHumanReadableModelId,
  parseDshSlashModelId,
  parseDshTupleModelId,
  sameDshModelId,
  toDshTupleModelId
} from './dsh-model-id'
import { agentSessionModelSelectionText } from './agent-session-model-selection'
import {
  nativeChatModelPillLabel,
  sayNativeChatSessionOptionEnglish
} from '../../native-chat/input/session-options/native-chat-session-option-labels'

describe('dsh-model-id', () => {
  it('parses and converts between JSON tuple and slash model IDs', () => {
    expect(parseDshTupleModelId('["kernex","deepseek-flash"]')).toEqual({
      provider: 'kernex',
      model: 'deepseek-flash'
    })
    expect(parseDshSlashModelId('kernex/deepseek-flash')).toEqual({
      provider: 'kernex',
      model: 'deepseek-flash'
    })
    expect(formatDshTupleModelId('kernex', 'deepseek-flash')).toBe('["kernex","deepseek-flash"]')
    expect(toDshTupleModelId('kernex/deepseek-flash')).toBe('["kernex","deepseek-flash"]')
    expect(toDshTupleModelId('["kernex","deepseek-flash"]')).toBe('["kernex","deepseek-flash"]')
    expect(sameDshModelId('kernex/deepseek-flash', '["kernex","deepseek-flash"]')).toBe(true)
    expect(sameDshModelId('agentrouter/deepseek-flash', '["kernex","deepseek-flash"]')).toBe(false)
  })

  it('formats tuple and provider-prefixed model IDs cleanly for display', () => {
    expect(formatHumanReadableModelId('["kernex","deepseek-flash"]')).toBe('deepseek-flash')
    expect(formatHumanReadableModelId('kernex/deepseek-flash', { sourceName: 'kernex' })).toBe(
      'deepseek-flash'
    )
    expect(formatHumanReadableModelId('nb-ds/deepseek-flash', { stripProviderPrefix: true })).toBe(
      'deepseek-flash'
    )
    // Non-DSH provider/model IDs whose prefix differs from sourceName remain intact.
    expect(formatHumanReadableModelId('openai/gpt-5', { sourceName: 'OpenRouter' })).toBe(
      'openai/gpt-5'
    )
  })

  it('never leaks raw JSON tuples in chat model selection dividers or bottom pill labels', () => {
    expect(
      agentSessionModelSelectionText({
        model: '["kernex","deepseek-flash"]',
        effort: 'high',
        source: 'api',
        sourceName: 'kernex'
      })
    ).toBe('Next messages use deepseek-flash · High · kernex')

    expect(
      agentSessionModelSelectionText({
        model: 'kernex/deepseek-flash',
        effort: 'high',
        source: 'api',
        sourceName: 'kernex'
      })
    ).toBe('Next messages use deepseek-flash · High · kernex')

    expect(
      agentSessionModelSelectionText({
        model: 'nb-ds/deepseek-flash',
        effort: 'high',
        source: 'api',
        sourceName: 'NBapi'
      })
    ).toBe('Next messages use deepseek-flash · High · NBapi')

    expect(
      agentSessionModelSelectionText({
        model: 'openai/gpt-5',
        source: 'api',
        sourceName: 'OpenRouter'
      })
    ).toBe('Next messages use openai/gpt-5 · OpenRouter')

    expect(
      nativeChatModelPillLabel(
        {
          id: 'model',
          label: 'Model',
          kind: {
            type: 'select',
            currentValue: '["kernex","deepseek-flash"]',
            choices: []
          },
          settable: true,
          valueSource: 'reported',
          transport: 'agent-session'
        },
        sayNativeChatSessionOptionEnglish
      )
    ).toBe('deepseek-flash')

    expect(
      nativeChatModelPillLabel(
        {
          id: 'model',
          label: 'Model',
          kind: {
            type: 'select',
            currentValue: 'kernex/deepseek-flash',
            choices: [{ value: '["kernex","deepseek-flash"]', label: 'DeepSeek V4.1 Flash' }]
          },
          settable: true,
          valueSource: 'reported',
          transport: 'agent-session'
        },
        sayNativeChatSessionOptionEnglish
      )
    ).toBe('DeepSeek V4.1 Flash')
  })
})

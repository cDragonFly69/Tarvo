import { describe, expect, it } from 'vitest'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { nativeChatModelRoute } from './native-chat-route-model-choices'

const descriptor: SessionOptionDescriptor = {
  id: 'model',
  label: 'Model',
  category: 'model',
  transport: 'agent-session',
  settable: true,
  valueSource: 'applied',
  kind: {
    type: 'select',
    currentValue: 'relay-model-a',
    choices: [{ value: 'relay-model-a', label: 'Relay Model A' }]
  }
}

function apiProvider(
  levels: string[],
  extra: Partial<CcSwitchProvider> & { modelId?: string } = {}
): CcSwitchProvider {
  const { modelId = 'relay-model-a', ...rest } = extra
  return {
    id: `ccs-${'a'.repeat(64)}`,
    name: 'Relay',
    current: false,
    authentication: 'api',
    models: [
      {
        id: modelId,
        label: modelId,
        reasoningLevels: levels,
        reasoningConfigured: true
      }
    ],
    ...rest
  }
}

describe('nativeChatModelRoute effort normalization', () => {
  it('preserves an effort the target model supports when switching provider', () => {
    const route = nativeChatModelRoute(
      'relay-model-a',
      apiProvider(['low', 'medium', 'high']),
      'codex',
      descriptor,
      [],
      'high'
    )
    expect(route).toMatchObject({
      providerId: `ccs-${'a'.repeat(64)}`,
      model: 'relay-model-a',
      effort: 'high'
    })
  })

  it('normalizes when the target model declares a different effort set', () => {
    const provider = apiProvider(['medium', 'xhigh'])
    expect(
      nativeChatModelRoute('relay-model-a', provider, 'codex', descriptor, [], 'high')?.effort
    ).toBe('medium')
    expect(
      nativeChatModelRoute('relay-model-a', provider, 'codex', descriptor, [], 'low')?.effort
    ).toBe('medium')
    expect(
      nativeChatModelRoute('relay-model-a', provider, 'codex', descriptor, [], 'xhigh')?.effort
    ).toBe('xhigh')
  })

  it('falls back to defaults or the lowest supported level for missing, empty, or invalid effort', () => {
    const provider = apiProvider(['low', 'medium', 'high'])
    for (const effort of [undefined, '', '  ', 'default', 'turbo']) {
      expect(
        nativeChatModelRoute('relay-model-a', provider, 'codex', descriptor, [], effort)?.effort
      ).toBe('low')
    }
    expect(
      nativeChatModelRoute(
        'relay-model-a',
        provider,
        'codex',
        descriptor,
        [],
        undefined,
        undefined,
        'medium'
      )?.effort
    ).toBe('medium')
  })

  it('omits effort when the target model declares no adjustable reasoning levels', () => {
    const provider = apiProvider([], {
      models: [
        {
          id: 'relay-model-a',
          label: 'Relay Model A',
          reasoningLevels: [],
          reasoningUnavailable: true,
          reasoningConfigured: true
        }
      ]
    })
    const route = nativeChatModelRoute('relay-model-a', provider, 'codex', descriptor, [], 'high')
    expect(route.effort).toBeUndefined()
  })
})

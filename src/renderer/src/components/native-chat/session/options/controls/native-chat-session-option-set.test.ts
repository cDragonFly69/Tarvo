import { describe, expect, it, vi } from 'vitest'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { selectNativeChatModelOption } from './native-chat-session-option-set'

describe('selectNativeChatModelOption', () => {
  it('keeps the current effort when clearing a route back to the native model', async () => {
    const select = vi.fn(async () => {})
    const route = { app: 'antigravity' as const, providerId: `ccs-${'a'.repeat(64)}`, model: 'old' }
    const model: SessionOptionDescriptor = {
      id: 'model',
      label: 'Model',
      category: 'model',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'old',
        choices: [
          { value: 'old', label: 'Old' },
          { value: 'new', label: 'New' }
        ]
      }
    }
    await selectNativeChatModelOption({
      value: 'new',
      currentModel: 'old',
      picked: true,
      route,
      model,
      ccSwitch: {
        app: 'antigravity',
        selection: { route, canChange: true },
        select
      } as never,
      routeFor: vi.fn(() => route),
      effort: 'high',
      onPickModel: vi.fn(async () => {}),
      notePick: vi.fn()
    })
    expect(select).toHaveBeenCalledWith(null, 'new', true, 'high')
  })

  it('uses onPickModel when busy on the current effective API provider without a pinned route', async () => {
    const select = vi.fn(async () => {})
    const onPickModel = vi.fn(async () => {})
    const provider = {
      id: `ccs-${'b'.repeat(64)}`,
      name: 'Kernex',
      current: true,
      authentication: 'api' as const,
      models: [
        { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro', reasoningLevels: [] },
        { id: 'deepseek-flash', label: 'deepseek-flash', reasoningLevels: [] }
      ]
    }
    const model: SessionOptionDescriptor = {
      id: 'model',
      label: 'Model',
      category: 'model',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'claude-opus-5-5',
        choices: [{ value: 'claude-opus-5-5', label: 'claude-opus-5-5' }]
      }
    }
    await selectNativeChatModelOption({
      value: 'deepseek-v4-pro',
      supplier: provider,
      currentModel: 'claude-opus-5-5',
      picked: false,
      route: null,
      model,
      ccSwitch: {
        app: 'claude',
        selection: {
          route: null,
          effectiveRoute: {
            providerId: provider.id,
            providerLabel: 'Kernex',
            authentication: 'api',
            source: 'native_api'
          },
          canChange: false,
          canChangeOptions: false,
          reasonCode: 'busy'
        },
        select
      } as never,
      routeFor: vi.fn((value: string) => ({
        app: 'claude' as const,
        providerId: provider.id,
        model: value
      })),
      effort: 'high',
      onPickModel,
      notePick: vi.fn()
    })
    expect(onPickModel).toHaveBeenCalledWith('deepseek-v4-pro')
    expect(select).not.toHaveBeenCalled()
  })

  it('pins the CC Switch route when idle on the current effective API provider', async () => {
    const select = vi.fn(async () => {})
    const onPickModel = vi.fn(async () => {})
    const provider = {
      id: `ccs-${'c'.repeat(64)}`,
      name: 'Kernex',
      current: true,
      authentication: 'api' as const,
      models: [{ id: 'deepseek-v4-pro', label: 'deepseek-v4-pro', reasoningLevels: [] }]
    }
    const model: SessionOptionDescriptor = {
      id: 'model',
      label: 'Model',
      category: 'model',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'claude-opus-5-5',
        choices: [{ value: 'claude-opus-5-5', label: 'claude-opus-5-5' }]
      }
    }
    await selectNativeChatModelOption({
      value: 'deepseek-v4-pro',
      supplier: provider,
      currentModel: 'claude-opus-5-5',
      picked: false,
      route: null,
      model,
      ccSwitch: {
        app: 'claude',
        selection: {
          route: null,
          effectiveRoute: {
            providerId: provider.id,
            providerLabel: 'Kernex',
            authentication: 'api',
            source: 'native_api'
          },
          canChange: true,
          canChangeOptions: true
        },
        select
      } as never,
      routeFor: vi.fn((value: string) => ({
        app: 'claude' as const,
        providerId: provider.id,
        model: value
      })),
      effort: 'high',
      onPickModel,
      notePick: vi.fn()
    })
    expect(select).toHaveBeenCalledWith(
      { app: 'claude', providerId: provider.id, model: 'deepseek-v4-pro' },
      undefined,
      true
    )
    expect(onPickModel).not.toHaveBeenCalled()
  })
})

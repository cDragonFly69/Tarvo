// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import {
  launchBrowsedModel,
  switchCompatibleModelSource,
  useModelSourceSelection
} from './model-source-selection'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'

function nbapiProvider(): CcSwitchProvider {
  return {
    id: 'nb',
    name: 'NBapi',
    current: true,
    authentication: 'api',
    models: [
      {
        id: 'nb-ds/deepseek-flash',
        label: 'deepseek-flash',
        reasoningLevels: ['high'],
        configured: true
      }
    ]
  }
}

describe('model-source-selection account auth handling', () => {
  it('clears the CC Switch route when a dsh chat returns to client configuration', async () => {
    const select = vi.fn(async () => {})
    const setBrowse = vi.fn()
    const control = {
      app: 'dsh' as const,
      currentClientApp: 'dsh' as const,
      providers: [nbapiProvider()],
      selection: {
        canChange: true,
        route: { app: 'dsh' as const, providerId: 'nb', model: 'nb-ds/deepseek-flash' }
      },
      select
    } as unknown as NativeChatCcSwitchControl
    const { result } = renderHook(() =>
      useModelSourceSelection(true, control, 'nb-ds/deepseek-flash', setBrowse)
    )
    let switched: boolean | undefined
    await act(async () => {
      switched = await result.current.selectCompatible(
        { app: 'dsh', brand: 'deepseek' },
        vi.fn(),
        []
      )
    })
    expect(switched).toBe(true)
    expect(select).toHaveBeenCalledWith(null, 'nb-ds/deepseek-flash')
    expect(setBrowse).toHaveBeenCalledWith(null)
  })

  it('leaves a locked dsh route in place when the chat cannot change source', async () => {
    const select = vi.fn(async () => {})
    const setBrowse = vi.fn()
    const control = {
      app: 'dsh' as const,
      currentClientApp: 'dsh' as const,
      providers: [],
      selection: { canChange: false, route: { app: 'dsh' as const, providerId: 'nb', model: 'm' } },
      select
    } as unknown as NativeChatCcSwitchControl
    const { result } = renderHook(() => useModelSourceSelection(true, control, 'm', setBrowse))
    let switched: boolean | undefined
    await act(async () => {
      switched = await result.current.selectCompatible({ app: 'dsh' }, vi.fn(), [])
    })
    expect(switched).toBeUndefined()
    expect(select).not.toHaveBeenCalled()
  })

  it('keeps Antigravity account providers on the native account route despite stale API metadata', async () => {
    const startChat = vi.fn().mockResolvedValue(undefined)
    const routeFor = vi.fn(() => ({
      app: 'antigravity' as const,
      providerId: 'antigravity-account:acct-1',
      model: 'gemini-4-neon'
    }))
    const provider: CcSwitchProvider = {
      id: 'antigravity-account:acct-1',
      name: 'me@example.com',
      current: true,
      authentication: 'api',
      subscription: true,
      models: []
    }
    await launchBrowsedModel(
      { startChat } as never,
      'antigravity',
      'gemini-4-neon',
      provider,
      undefined,
      routeFor
    )
    expect(routeFor).not.toHaveBeenCalled()
    expect(startChat).toHaveBeenCalledWith(
      'antigravity',
      null,
      'gemini-4-neon',
      'acct-1',
      undefined
    )
  })

  it('does not query the API model catalog for an account provider with stale API metadata', async () => {
    const models = vi.fn()
    Object.assign(window, { api: { ccSwitch: { models } } })
    const provider: CcSwitchProvider = {
      id: 'account:system',
      name: 'me@example.com',
      current: true,
      authentication: 'api',
      models: []
    }
    const control = {
      selection: { canChange: true, route: null },
      select: vi.fn()
    }
    const routeFor = vi.fn()
    const switched = await switchCompatibleModelSource(
      control as never,
      'codex',
      provider,
      'custom-model',
      routeFor
    )
    expect(switched).toBe(false)
    expect(models).not.toHaveBeenCalled()
  })
})

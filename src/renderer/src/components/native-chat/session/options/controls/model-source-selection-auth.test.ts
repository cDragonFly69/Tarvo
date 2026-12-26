// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import {
  continueModelSourceSelection,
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

function kernexProvider(): CcSwitchProvider {
  return {
    id: `ccs-${'22'.repeat(32)}`,
    name: 'kernex',
    current: false,
    authentication: 'api',
    models: [
      {
        id: 'kernex/deepseek-flash',
        label: 'deepseek-flash',
        reasoningLevels: ['off', 'low', 'high', 'max'],
        reasoningConfigured: true,
        configured: true
      }
    ]
  }
}

function agentRouterProvider(): CcSwitchProvider {
  return {
    id: `ccs-${'33'.repeat(32)}`,
    name: 'agentrouter',
    current: false,
    authentication: 'api',
    models: [
      {
        id: 'agentrouter/deepseek-v3',
        label: 'deepseek-v3',
        reasoningLevels: ['low', 'high'],
        reasoningConfigured: true,
        configured: true
      }
    ]
  }
}

describe('model-source-selection account auth handling', () => {
  it('clears the CC Switch route and stale provider model when a dsh chat returns to client configuration', async () => {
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
    expect(select).toHaveBeenCalledWith(null, undefined)
    expect(setBrowse).toHaveBeenCalledWith(null)
  })

  it('switches a dsh chat across client config, kernex, NBapi, and agentrouter without snapping back', async () => {
    const kernex = kernexProvider()
    const nbapi = nbapiProvider()
    const router = agentRouterProvider()
    let currentRoute: { app: 'dsh'; providerId: string; model: string; effort?: string } | null =
      null
    const select = vi.fn(async (route: typeof currentRoute) => {
      currentRoute = route
    })
    const setBrowse = vi.fn()
    const routeFor = (model: string, provider: CcSwitchProvider, app: 'dsh', effort?: string) => ({
      app,
      providerId: provider.id,
      model,
      ...(effort ? { effort } : {})
    })
    const makeControl = () =>
      ({
        app: 'dsh' as const,
        currentClientApp: 'dsh' as const,
        providers: [kernex, nbapi, router],
        selection: { canChange: true, route: currentRoute },
        select
      }) as unknown as NativeChatCcSwitchControl

    // 1. Client configuration (["deepseek-official","deepseek-flash"]) -> kernex
    const step1 = renderHook(() =>
      useModelSourceSelection(
        true,
        makeControl(),
        '["deepseek-official","deepseek-flash"]',
        setBrowse
      )
    )
    await act(async () => {
      expect(
        await step1.result.current.selectCompatible(
          { app: 'dsh', providerId: kernex.id, brand: 'deepseek' },
          routeFor as never,
          []
        )
      ).toBe(true)
    })
    expect(currentRoute).toEqual({
      app: 'dsh',
      providerId: kernex.id,
      model: 'kernex/deepseek-flash'
    })
    expect(setBrowse).toHaveBeenLastCalledWith(null)

    // 2. kernex -> NBapi (matches bare model deepseek-flash)
    const step2 = renderHook(() =>
      useModelSourceSelection(true, makeControl(), 'kernex/deepseek-flash', setBrowse)
    )
    await act(async () => {
      expect(
        await step2.result.current.selectCompatible(
          { app: 'dsh', providerId: nbapi.id, brand: 'deepseek' },
          routeFor as never,
          []
        )
      ).toBe(true)
    })
    expect(currentRoute).toEqual({
      app: 'dsh',
      providerId: nbapi.id,
      model: 'nb-ds/deepseek-flash'
    })

    // 3. NBapi -> agentrouter (different model catalog -> falls back to configured/first model)
    const step3 = renderHook(() =>
      useModelSourceSelection(true, makeControl(), 'nb-ds/deepseek-flash', setBrowse)
    )
    await act(async () => {
      expect(
        await step3.result.current.selectCompatible(
          { app: 'dsh', providerId: router.id, brand: 'deepseek' },
          routeFor as never,
          []
        )
      ).toBe(true)
    })
    expect(currentRoute).toEqual({
      app: 'dsh',
      providerId: router.id,
      model: 'agentrouter/deepseek-v3'
    })

    // 4. agentrouter -> Client configuration (clears route & stale model)
    const step4 = renderHook(() =>
      useModelSourceSelection(true, makeControl(), 'agentrouter/deepseek-v3', setBrowse)
    )
    await act(async () => {
      expect(
        await step4.result.current.selectCompatible(
          { app: 'dsh', brand: 'deepseek' },
          routeFor as never,
          []
        )
      ).toBe(true)
    })
    expect(currentRoute).toBeNull()
    expect(select).toHaveBeenLastCalledWith(null, undefined)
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

  it('drops custom or active CC Switch dsh models when returning to client configuration', async () => {
    const select = vi.fn(async () => {})
    const setBrowse = vi.fn()
    const control = {
      app: 'dsh' as const,
      currentClientApp: 'dsh' as const,
      providers: [nbapiProvider()],
      selection: {
        canChange: true,
        route: { app: 'dsh' as const, providerId: 'nb', model: 'manual-custom/deepseek-x' }
      },
      select
    } as unknown as NativeChatCcSwitchControl
    const { result } = renderHook(() =>
      useModelSourceSelection(true, control, 'manual-custom/deepseek-x', setBrowse)
    )
    await act(async () => {
      expect(
        await result.current.selectCompatible({ app: 'dsh', brand: 'deepseek' }, vi.fn(), [])
      ).toBe(true)
    })
    expect(select).toHaveBeenLastCalledWith(null, undefined)

    select.mockClear()
    const continued = await continueModelSourceSelection({
      target: { app: 'dsh', brand: 'deepseek' },
      currentClient: 'dsh',
      canChange: true,
      currentModel: 'manual-custom/deepseek-x',
      select,
      setBrowse,
      selectAntigravityAccount: vi.fn(async () => {}),
      route: { model: 'manual-custom/deepseek-x' }
    })
    expect(continued).toBe(true)
    expect(select).toHaveBeenCalledWith(null, undefined)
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

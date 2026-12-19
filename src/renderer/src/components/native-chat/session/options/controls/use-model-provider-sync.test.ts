// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AntigravityAccountState } from '../../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  resetAntigravityProviderSourcesCacheForTest,
  useAntigravityProviderSources
} from './use-antigravity-provider-sources'
import type { CcSwitchRoute } from '../../../../../../../shared/cc-switch/cc-switch-types'
import { switchCompatibleModelSource, type ModelRouteBuilder } from './model-source-selection'
import { useNativeChatCcSwitch } from './use-native-chat-cc-switch'
import { useNativeChatModelEffort } from './use-native-chat-model-effort'
import { resolveSessionProviderDisplay } from './provider-auth-mode'
import type {
  CcSwitchProvider,
  CcSwitchSelection
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { Bot } from '../../../../../../../shared/bot-types'

const { callAntigravityAccountsMock, readModelMenuCatalogMock, readHostBotsMock, updateBotMock } =
  vi.hoisted(() => ({
    callAntigravityAccountsMock: vi.fn(),
    readModelMenuCatalogMock: vi.fn(),
    readHostBotsMock: vi.fn(),
    updateBotMock: vi.fn()
  }))

vi.mock('@/lib/bot-catalog', () => ({
  readHostBots: (...args: unknown[]) => readHostBotsMock(...args),
  updateBot: (...args: unknown[]) => updateBotMock(...args)
}))

vi.mock('@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client', () => ({
  callAntigravityAccounts: (...args: unknown[]) => callAntigravityAccountsMock(...args)
}))

vi.mock('@/runtime/native-chat/model-catalogs/model-menu-catalog-read', () => ({
  readModelMenuCatalog: (...args: unknown[]) => readModelMenuCatalogMock(...args)
}))

vi.mock('@/runtime/native-chat/status/structured-agent-session-status-feed', () => ({
  getStructuredAgentSessionStatusFeed: () => ({
    activate: () => () => {},
    subscribeSession: () => () => {},
    getSnapshot: () => new Map()
  })
}))

vi.mock('@/lib/agent-session/launch/structured-agent-session-launch-state-store', () => ({
  getStructuredLaunchStateBySessionId: () => null,
  subscribeStructuredAgentLaunchStatus: () => () => {}
}))

describe('model and provider initial sync without opening picker', () => {
  beforeEach(() => {
    resetAntigravityProviderSourcesCacheForTest()
    callAntigravityAccountsMock.mockReset()
    readModelMenuCatalogMock.mockReset()
    readHostBotsMock.mockReset()
    updateBotMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Reflect.deleteProperty(window, 'api')
  })

  it('loads Antigravity account providers immediately when accountsEnabled is true even while picker is closed', async () => {
    const accountState: AntigravityAccountState = {
      accounts: [
        {
          id: 'acct-bot',
          email: 'bot-worker@gmail.com',
          subject: 'sub-bot',
          authMethod: 'google',
          createdAt: 1,
          updatedAt: 2
        }
      ],
      activeAccountId: 'acct-bot',
      selectedAccountId: 'acct-bot',
      currentAccount: {
        email: 'bot-worker@gmail.com',
        subject: 'sub-bot',
        authMethod: 'google',
        identityKnown: true
      }
    }
    callAntigravityAccountsMock.mockResolvedValue(accountState)

    const { result } = renderHook(() => useAntigravityProviderSources(true, false))

    await waitFor(() => {
      expect(result.current.providers).toHaveLength(1)
    })
    expect(result.current.providers[0]?.name).toBe('bot-worker@gmail.com')
    expect(result.current.activeProviderId).toBe('antigravity-account:acct-bot')
    // Model catalog probing stays deferred until the picker opens.
    expect(readModelMenuCatalogMock).not.toHaveBeenCalled()
  })

  it('round-trips an API route through both official sources without API catalog access', async () => {
    const model = 'gpt-6.3-astra'
    const api: CcSwitchProvider = {
      id: `ccs-${'a'.repeat(64)}`,
      name: 'Relay',
      current: true,
      authentication: 'api',
      models: [{ id: model, label: model, reasoningLevels: ['high'] }]
    }
    const account: CcSwitchProvider = {
      id: 'account:system',
      name: 'System',
      current: true,
      authentication: 'official',
      subscription: true,
      models: []
    }
    const official: CcSwitchProvider = {
      id: `ccs-${'b'.repeat(64)}`,
      name: 'Official',
      current: false,
      authentication: 'official',
      models: [{ id: 'gpt-5', label: 'GPT-5', reasoningLevels: [] }]
    }
    const selection: CcSwitchSelection = {
      route: { app: 'codex', providerId: api.id, model, effort: 'high' },
      canChange: true
    }
    const control = {
      selection,
      select: async (route: CcSwitchSelection['route']) => {
        selection.route = route
      }
    }
    const build: ModelRouteBuilder = (value, provider, app, effort) => ({
      app,
      model: value,
      providerId: provider.id,
      effort
    })
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        ccSwitch: {
          models: async () => {
            throw new Error('API catalog requires an API key')
          }
        }
      }
    })
    for (const target of [account, official, api]) {
      expect(await switchCompatibleModelSource(control, 'codex', target, model, build)).toBe(true)
      expect(selection.route).toEqual({
        app: 'codex',
        providerId: target.id,
        model,
        effort: 'high'
      })
    }
    const restricted = {
      ...official,
      models: official.models.map((m) => ({ ...m, configured: true as const }))
    }
    expect(await switchCompatibleModelSource(control, 'codex', restricted, model, build)).toBe(
      false
    )
    expect(selection.route?.providerId).toBe(api.id)
  })

  it('keeps late model replies and failed switches isolated by account', async () => {
    const accounts = ['a', 'b'].map((id) => ({ id, email: `${id}@example.com` }))
    const state = (id: string) => ({ accounts, activeAccountId: id, selectedAccountId: id })
    const listing = (id: string) => ({ origin: 'probe', models: [{ id, label: id, efforts: [] }] })
    callAntigravityAccountsMock
      .mockResolvedValueOnce(state('a'))
      .mockResolvedValueOnce(state('b'))
      .mockRejectedValueOnce(new Error('denied'))
    let finish!: (v: unknown) => void
    readModelMenuCatalogMock
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        })
      )
      .mockResolvedValue(listing('b-only'))
    const { result, unmount } = renderHook(() => useAntigravityProviderSources(true))
    await waitFor(() => expect(result.current.modelCatalog.loading).toBe(true))
    await act(async () => result.current.selectAccount('antigravity-account:b'))
    await waitFor(() => expect(result.current.modelCatalog.models[0]?.id).toBe('b-only'))
    await act(async () => {
      finish(listing('a-only'))
    })
    expect(result.current.providers.map((p) => p.models.map((m) => m.id))).toEqual([[], ['b-only']])
    await act(async () => {
      await expect(result.current.selectAccount('antigravity-account:a')).rejects.toThrow('denied')
    })
    expect(result.current.activeProviderId).toBe('antigravity-account:b')
    expect(result.current.modelCatalog.models[0]?.id).toBe('b-only')
    unmount()
  })

  it('keeps a supported model and effort without routing an unsupported selection', async () => {
    const route = { app: 'codex' as const, providerId: 'account:a', model: 'm', effort: 'high' }
    const selected: string[] = []
    const control = {
      selection: { route, canChange: true },
      select: async (next: CcSwitchRoute | null) => {
        if (next) {
          selected.push([next.providerId, next.model, next.effort].join('/'))
        }
      }
    }
    const provider = {
      id: 'account:b',
      name: 'B',
      current: false,
      subscription: true as const,
      models: [{ id: 'm', label: 'M', reasoningLevels: ['high'] }]
    }
    const build: ModelRouteBuilder = (model, p, app, effort) => ({
      model,
      providerId: p.id,
      app,
      effort
    })
    expect(await switchCompatibleModelSource(control, 'codex', provider, 'm', build)).toBe(true)
    expect(
      await switchCompatibleModelSource(control, 'codex', provider, 'unavailable', build)
    ).toBe(false)
    expect(
      await switchCompatibleModelSource(control, 'codex', { ...provider, models: [] }, 'm', build)
    ).toBe(false)
    expect(selected).toEqual(['account:b/m/high'])
  })

  it('refreshes CC Switch providers when switching into another session of the same app', async () => {
    const providerA = {
      id: `ccs-${'a'.repeat(64)}`,
      name: 'Provider A',
      current: true,
      authentication: 'api' as const,
      models: []
    }
    const providerB = {
      id: `ccs-${'b'.repeat(64)}`,
      name: 'Provider B',
      current: false,
      authentication: 'api' as const,
      models: []
    }
    const listMock = vi
      .fn()
      .mockResolvedValueOnce([providerA])
      .mockResolvedValue([providerA, providerB])
    const accountsMock = vi.fn().mockResolvedValue([])
    const selectionMock = vi.fn(async (sessionId: string) =>
      sessionId === 'session-1'
        ? {
            route: { app: 'codex' as const, providerId: providerA.id, model: 'gpt-5.3-codex' },
            canChange: true,
            canChangeOptions: true
          }
        : {
            route: { app: 'codex' as const, providerId: providerB.id, model: 'gpt-5.4' },
            canChange: true,
            canChangeOptions: true
          }
    )

    Object.defineProperty(window, 'api', {
      configurable: true,
      writable: true,
      value: {
        ccSwitch: {
          list: listMock,
          accounts: accountsMock,
          selection: selectionMock,
          select: vi.fn()
        }
      }
    })

    const { result, rerender } = renderHook(
      ({ sessionId }: { sessionId: string }) => useNativeChatCcSwitch(sessionId, 'codex'),
      { initialProps: { sessionId: 'session-1' } }
    )

    await waitFor(() => {
      expect(result.current.selection?.route?.providerId).toBe(providerA.id)
    })

    await act(async () => {
      rerender({ sessionId: 'session-2' })
    })

    await waitFor(() => {
      expect(result.current.selection?.route?.providerId).toBe(providerB.id)
      expect(result.current.providers.some((entry) => entry.id === providerB.id)).toBe(true)
    })
  })

  it.each([
    { providerId: 'sub-acct-bot-9', providerLabel: 'bot-sub@example.com', accountId: 'acct-bot-9' },
    { providerId: `ccs-${'a'.repeat(64)}`, providerLabel: 'xsj-1000', accountId: undefined }
  ])(
    'displays the effective model and $providerLabel before the catalog loads',
    async ({ providerId, providerLabel, accountId }) => {
      const selectionMock = vi.fn(async () => ({
        route: null,
        canChange: false,
        canChangeOptions: false,
        nativeAccount: accountId ? undefined : { kind: 'api-key', source: 'running' },
        effectiveRoute: {
          modelId: 'gpt-5.4',
          effort: 'high',
          providerId,
          providerLabel,
          accountId,
          source: 'provider_default'
        }
      }))

      Object.defineProperty(window, 'api', {
        configurable: true,
        writable: true,
        value: {
          ccSwitch: {
            list: vi.fn().mockResolvedValue([]),
            accounts: vi.fn().mockResolvedValue([]),
            officialModels: vi.fn().mockResolvedValue({ models: [], error: null, nextCheckAt: 0 }),
            selection: selectionMock,
            select: vi.fn()
          }
        }
      })

      const fallbackModel: SessionOptionDescriptor = {
        id: 'model',
        label: 'Model',
        category: 'model',
        transport: 'agent-session',
        valueSource: 'unknown',
        settable: false,
        kind: { type: 'select', choices: [], placeholder: 'Codex' }
      }

      const { result } = renderHook(() => {
        const ccSwitch = useNativeChatCcSwitch('bot-session-closed-popover', 'codex')
        const effectiveRoute = ccSwitch.selection?.effectiveRoute
        const currentModel = ccSwitch.selection?.route?.model ?? effectiveRoute?.modelId
        const display = resolveSessionProviderDisplay(ccSwitch)
        const effort = useNativeChatModelEffort({
          app: 'codex',
          agent: 'codex',
          providerId: undefined,
          route: ccSwitch.selection?.route,
          provider: display.provider,
          selectedProviderLabel: display.providerLabel,
          model: fallbackModel,
          options: [],
          selection: ccSwitch.selection,
          currentModel,
          apiProviderRoute: false,
          editingCurrentSource: true,
          t: ((_k: string, d?: string) => d ?? _k) as never
        })
        return { ccSwitch, effort }
      })

      await waitFor(() => {
        expect(result.current.effort.label).toBe('gpt-5.4')
        expect(result.current.effort.trigger.sourceLabel).toBe(providerLabel)
      })
    }
  )

  it('refreshes CC Switch providers when switching into another session of the same app', async () => {
    const providerA = {
      id: `ccs-${'a'.repeat(64)}`,
      name: 'Provider A',
      current: true,
      authentication: 'api' as const,
      models: []
    }
    const providerB = {
      id: `ccs-${'b'.repeat(64)}`,
      name: 'Provider B',
      current: false,
      authentication: 'api' as const,
      models: []
    }
    const listMock = vi
      .fn()
      .mockResolvedValueOnce([providerA])
      .mockResolvedValue([providerA, providerB])
    const accountsMock = vi.fn().mockResolvedValue([])
    const selectionMock = vi.fn(async (sessionId: string) =>
      sessionId === 'session-1'
        ? {
            route: { app: 'codex' as const, providerId: providerA.id, model: 'gpt-5.3-codex' },
            canChange: true,
            canChangeOptions: true
          }
        : {
            route: { app: 'codex' as const, providerId: providerB.id, model: 'gpt-5.4' },
            canChange: true,
            canChangeOptions: true
          }
    )

    ;(window as { api?: unknown }).api = {
      ccSwitch: {
        list: listMock,
        accounts: accountsMock,
        selection: selectionMock,
        select: vi.fn()
      }
    }

    const { result, rerender } = renderHook(
      ({ sessionId }: { sessionId: string }) => useNativeChatCcSwitch(sessionId, 'codex'),
      { initialProps: { sessionId: 'session-1' } }
    )

    await waitFor(() => {
      expect(result.current.selection?.route?.providerId).toBe(providerA.id)
    })

    await act(async () => {
      rerender({ sessionId: 'session-2' })
    })

    await waitFor(() => {
      expect(result.current.selection?.route?.providerId).toBe(providerB.id)
      expect(result.current.providers.some((entry) => entry.id === providerB.id)).toBe(true)
    })
  })
  it('normalizes a missing routed effort after switching to a model without a saved value', () => {
    const route = {
      app: 'codex' as const,
      providerId: `ccs-${'a'.repeat(64)}`,
      model: 'gpt-6-astra'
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
        currentValue: 'custom-unlisted-model',
        choices: [{ value: 'custom-unlisted-model', label: 'Custom Model' }]
      }
    }
    const { result } = renderHook(() =>
      useNativeChatModelEffort({
        app: 'codex',
        agent: 'codex',
        providerId: undefined,
        route,
        provider: undefined,
        selectedProviderLabel: 'Relay',
        model,
        options: [],
        selection: { route, canChange: true, canChangeOptions: true },
        currentModel: 'gpt-6-astra',
        apiProviderRoute: false,
        editingCurrentSource: true,
        t: ((_key: string, fallback?: string) => fallback ?? _key) as never
      })
    )
    expect(result.current.effort?.kind.type).toBe('select')
    if (result.current.effort?.kind.type !== 'select') {
      throw new Error('expected effort select')
    }
    expect(result.current.effort.kind.currentValue).toBe('low')
    expect(result.current.effortLabel).toBe('Low')
    expect(result.current.trigger.effortLabel).toBe('Low')
    expect(result.current.trigger.meter.currentValue).toBe('low')
  })

  it('normalizes native default effort when writing a Home Chat pick back to its bot', async () => {
    const selectMock = vi.fn(async () => ({
      route: null,
      canChange: true,
      canChangeOptions: true
    }))
    Object.defineProperty(window, 'api', {
      configurable: true,
      writable: true,
      value: {
        ccSwitch: {
          list: vi.fn().mockResolvedValue([]),
          accounts: vi.fn().mockResolvedValue([]),
          selection: vi.fn().mockResolvedValue({
            route: null,
            canChange: true,
            canChangeOptions: true
          }),
          select: selectMock
        }
      }
    })
    const home = {
      id: 'bot-home',
      hostId: 'local',
      agent: 'codex',
      chatSessionId: 'bot-home-session',
      launch: { model: 'old-model', options: { effort: 'high' } }
    } as unknown as Bot
    readHostBotsMock.mockReturnValue([home])
    updateBotMock.mockResolvedValue(home)
    const { result, unmount } = renderHook(() => useNativeChatCcSwitch('bot-home-session', 'codex'))
    await waitFor(() => expect(result.current.selection).not.toBeNull())
    await act(async () => {
      await result.current.select(null, 'gpt-6.1-sol', true, 'default')
    })
    expect(selectMock).toHaveBeenLastCalledWith({
      sessionId: 'bot-home-session',
      route: null,
      nativeModel: 'gpt-6.1-sol',
      nativeEffort: 'default',
      modelPicked: true
    })
    expect(updateBotMock).toHaveBeenLastCalledWith(home, {
      launch: { model: 'gpt-6.1-sol' }
    })
    await act(async () => {
      await result.current.select(null, 'gpt-6.1-sol', true, 'high')
    })
    expect(updateBotMock).toHaveBeenLastCalledWith(home, {
      launch: { model: 'gpt-6.1-sol', options: { effort: 'high' } }
    })
    unmount()
  })
})

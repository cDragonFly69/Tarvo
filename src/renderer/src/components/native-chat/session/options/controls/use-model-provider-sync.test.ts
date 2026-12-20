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

const { callAntigravityAccountsMock, readModelMenuCatalogMock } = vi.hoisted(() => ({
  callAntigravityAccountsMock: vi.fn(),
  readModelMenuCatalogMock: vi.fn()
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
})

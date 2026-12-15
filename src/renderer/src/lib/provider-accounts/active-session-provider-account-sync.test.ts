// @vitest-environment happy-dom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import type { AntigravityAccountState } from '../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CcSwitchRoute, CcSwitchSelection } from '../../../../shared/cc-switch/cc-switch-types'
import {
  resetProviderAccountSyncForTest,
  subscribeProviderAccountSync,
  targetProviderIdForAccount
} from './provider-account-sync'
import { syncActiveSessionProviderAccountSwitch } from './active-session-provider-account-sync'
import { useSidebarAccountSwitcher } from '@/components/sidebar/chrome/use-sidebar-account-switcher'
import { useNativeChatCcSwitch } from '@/components/native-chat/session/options/controls/use-native-chat-cc-switch'
import { useActiveSessionQuotaAccounts } from '@/components/status-bar/usage/use-active-session-quota-accounts'
import {
  resetAntigravityProviderSourcesCacheForTest,
  useAntigravityProviderSources
} from '@/components/native-chat/session/options/controls/use-antigravity-provider-sources'

const SESSION = 'session-active-test'
const WORKTREE = 'worktree-test'
const GROUP = 'group-test'
const TAB = 'tab-test'

const { h } = vi.hoisted(() => {
  const reading = (provider: ProviderRateLimits['provider']): ProviderRateLimits => ({
    provider,
    status: 'idle',
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null
  })
  return {
    h: {
      launchStates: new Map<string, unknown>(),
      launchListeners: new Set<(ids: readonly string[] | null) => void>(),
      statusCallbacks: new Map<string, Set<() => void>>(),
      controller: {
        rosterProviders: [reading('antigravity'), reading('codex'), reading('claude')],
        ownerUsage: {
          owner: { target: { kind: 'local' as const } },
          rateLimits: {
            codexTarget: { runtime: 'host' as const, wslDistro: undefined },
            claudeTarget: { runtime: 'host' as const, wslDistro: undefined }
          }
        },
        isRefreshing: false,
        handleRefresh: vi.fn(),
        handleOpenProviderAccounts: vi.fn()
      },
      agyState: {
        accounts: [
          {
            id: 'agy-a',
            email: 'agy-a@gmail.com',
            subject: 'agy-a',
            authMethod: 'google' as const,
            createdAt: 1,
            updatedAt: 2
          },
          {
            id: 'agy-b',
            email: 'agy-b@gmail.com',
            subject: 'agy-b',
            authMethod: 'google' as const,
            createdAt: 1,
            updatedAt: 2
          }
        ],
        activeAccountId: 'agy-a',
        selectedAccountId: 'agy-a',
        currentAccount: {
          email: 'agy-a@gmail.com',
          subject: 'agy-a',
          authMethod: 'google' as const,
          identityKnown: true
        }
      } as AntigravityAccountState,
      callAntigravity: vi.fn(async (...args: unknown[]): Promise<AntigravityAccountState> => {
        const op = args[2]
        const accountId = typeof args[3] === 'string' ? args[3] : undefined
        if (op === 'Select' && accountId) {
          h.agyState = {
            ...h.agyState,
            activeAccountId: accountId,
            selectedAccountId: accountId,
            currentAccount: {
              email: `${accountId}@gmail.com`,
              subject: accountId,
              authMethod: 'google',
              identityKnown: true
            }
          }
        }
        return h.agyState
      }),
      selectCodex: vi.fn(async (..._args: unknown[]) => ({})),
      selectClaude: vi.fn(async (..._args: unknown[]) => ({}))
    }
  }
})

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() }
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback?: string) => fallback ?? key
}))

vi.mock('@/lib/window-activity/use-now', () => ({
  useNow: () => 1_700_000_000_000
}))

vi.mock('@/components/status-bar/composition/use-status-bar-controller', () => ({
  useStatusBarController: () => h.controller
}))

vi.mock('@/runtime/native-chat/status/structured-agent-session-status-feed', () => ({
  getStructuredAgentSessionStatusFeed: () => ({
    activate: () => () => {},
    subscribeSession: (sessionId: string, callback: () => void) => {
      const set = h.statusCallbacks.get(sessionId) ?? new Set<() => void>()
      set.add(callback)
      h.statusCallbacks.set(sessionId, set)
      return () => set.delete(callback)
    },
    getSnapshot: () => new Map()
  })
}))

vi.mock('@/lib/agent-session/launch/structured-agent-session-launch-state-store', () => ({
  getStructuredLaunchStateBySessionId: (sessionId: string) => h.launchStates.get(sessionId),
  subscribeStructuredAgentLaunchStatus: (listener: (ids: readonly string[] | null) => void) => {
    h.launchListeners.add(listener)
    return () => h.launchListeners.delete(listener)
  }
}))

vi.mock('@/runtime/provider-accounts/observations/runtime-provider-account-selection', () => ({
  selectClaudeProviderAccount: (...args: unknown[]) => h.selectClaude(...args),
  selectCodexProviderAccount: (...args: unknown[]) => h.selectCodex(...args)
}))

vi.mock('@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client', () => ({
  callAntigravityAccounts: (...args: unknown[]) => h.callAntigravity(...args)
}))

type FakeCcSwitchInput = {
  sessionId: string
  route: CcSwitchRoute | null
  nativeModel?: string
  modelPicked?: boolean
}

function installCcSwitch(initial: CcSwitchSelection) {
  let current = initial
  const select = vi.fn(async (input: FakeCcSwitchInput) => {
    if (!current.canChange) {
      throw new Error(
        'Finish or stop the current work and queued messages before changing the API provider.'
      )
    }
    current = {
      ...current,
      route: input.route,
      ...(input.route ? { modelPicked: true as const } : { modelPicked: undefined })
    }
    return current
  })
  const selection = vi.fn(async () => current)
  const api = {
    list: vi.fn(async () => []),
    accounts: vi.fn(async () => []),
    models: vi.fn(async () => []),
    officialModels: vi.fn(async () => ({ models: [], error: null, nextCheckAt: 0 })),
    selection,
    select
  }
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: { ccSwitch: api, preflight: {} }
  })
  return {
    api,
    selection,
    select,
    current: () => current,
    setCurrent: (next: CcSwitchSelection) => {
      current = next
    }
  }
}

function setActiveSession(sessionId: string, agent: string, label = 'Chat'): void {
  useAppStore.setState({
    activeWorktreeId: WORKTREE,
    activeGroupIdByWorktree: { [WORKTREE]: GROUP },
    groupsByWorktree: {
      [WORKTREE]: [{ id: GROUP, worktreeId: WORKTREE, activeTabId: TAB, tabOrder: [TAB] }]
    },
    unifiedTabsByWorktree: {
      [WORKTREE]: [
        {
          id: TAB,
          entityId: sessionId,
          groupId: GROUP,
          worktreeId: WORKTREE,
          executionHostId: 'local',
          contentType: 'agent-session',
          agentSessionAgent: agent,
          label,
          customLabel: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    },
    activeTabId: TAB,
    fetchSettings: vi.fn(async () => {})
  } as never)
}

function renderActiveHooks(agent: string, includeAntigravity = false) {
  return renderHook(() => ({
    sidebar: useSidebarAccountSwitcher(false, () => {}),
    composer: useNativeChatCcSwitch(SESSION, agent),
    quota: useActiveSessionQuotaAccounts(),
    antigravity: useAntigravityProviderSources(includeAntigravity, false)
  }))
}

beforeEach(() => {
  resetProviderAccountSyncForTest()
  resetAntigravityProviderSourcesCacheForTest()
  h.launchStates.clear()
  h.launchListeners.clear()
  h.statusCallbacks.clear()
  h.selectCodex.mockReset()
  h.selectCodex.mockResolvedValue({})
  h.selectClaude.mockReset()
  h.selectClaude.mockResolvedValue({})
  h.controller.handleRefresh.mockClear()
  h.callAntigravity.mockImplementation(async (...args: unknown[]) => {
    const op = args[2]
    const accountId = typeof args[3] === 'string' ? args[3] : undefined
    if (op === 'Select' && accountId) {
      h.agyState = {
        ...h.agyState,
        activeAccountId: accountId,
        selectedAccountId: accountId,
        currentAccount: {
          email: `${accountId}@gmail.com`,
          subject: accountId,
          authMethod: 'google',
          identityKnown: true
        }
      }
    }
    return h.agyState
  })
})

afterEach(() => {
  cleanup()
  resetProviderAccountSyncForTest()
  resetAntigravityProviderSourcesCacheForTest()
  Reflect.deleteProperty(window, 'api')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('sidebar account switch synchronizes active composer provider', () => {
  it('updates a Codex session route and keeps model and effort', async () => {
    setActiveSession(SESSION, 'codex')
    const cc = installCcSwitch({
      route: { app: 'codex', providerId: 'account:acct-a', model: 'gpt-5.4', effort: 'high' },
      canChange: true,
      canChangeOptions: true
    })
    const { result } = renderActiveHooks('codex')
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-a')
    )
    const accountsReads = cc.api.accounts.mock.calls.length

    act(() => result.current.sidebar.handleSwitchAccount('codex', 'acct-b'))

    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-b')
    )
    await waitFor(() => expect(cc.api.accounts.mock.calls.length).toBeGreaterThan(accountsReads))
    expect(h.selectCodex).toHaveBeenCalledTimes(1)
    expect(cc.select).toHaveBeenCalledTimes(1)
    expect(cc.select).toHaveBeenCalledWith({
      sessionId: SESSION,
      route: {
        app: 'codex',
        providerId: 'account:acct-b',
        model: 'gpt-5.4',
        effort: 'high'
      }
    })
    expect(result.current.composer.selection?.route?.model).toBe('gpt-5.4')
    expect(result.current.composer.selection?.route?.effort).toBe('high')
    await waitFor(() => expect(result.current.quota.accounts.codex?.accountId).toBe('acct-b'))
    await act(async () => {})
    expect(cc.select).toHaveBeenCalledTimes(1)
  })

  it('updates a Claude bot chat session route', async () => {
    setActiveSession(SESSION, 'claude', 'Bot chat')
    const cc = installCcSwitch({
      route: {
        app: 'claude',
        providerId: 'account:cl-acct-a',
        model: 'claude-sonnet-4-5',
        effort: 'max'
      },
      canChange: true,
      canChangeOptions: true
    })
    const { result } = renderActiveHooks('claude')
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:cl-acct-a')
    )

    act(() => result.current.sidebar.handleSwitchAccount('claude', 'cl-acct-b'))

    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:cl-acct-b')
    )
    expect(h.selectClaude).toHaveBeenCalledTimes(1)
    expect(cc.select).toHaveBeenCalledWith({
      sessionId: SESSION,
      route: {
        app: 'claude',
        providerId: 'account:cl-acct-b',
        model: 'claude-sonnet-4-5',
        effort: 'max'
      }
    })
  })

  it('updates a native Antigravity session and its account catalog', async () => {
    setActiveSession(SESSION, 'antigravity')
    const cc = installCcSwitch({
      route: {
        app: 'antigravity',
        providerId: 'antigravity-account:agy-a',
        model: 'gemini-4-neon',
        effort: 'high'
      },
      canChange: true,
      canChangeOptions: true
    })
    const { result } = renderActiveHooks('antigravity', true)
    await waitFor(() =>
      expect(result.current.antigravity.providers.some((p) => p.current)).toBe(true)
    )
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('antigravity-account:agy-a')
    )

    act(() => result.current.sidebar.handleSwitchAccount('antigravity', 'agy-b'))

    await waitFor(() =>
      expect(result.current.antigravity.activeProviderId).toBe('antigravity-account:agy-b')
    )
    await waitFor(() => expect(result.current.composer.selection?.route).toBeNull())
    expect(h.callAntigravity).toHaveBeenCalledWith(
      { kind: 'local' },
      { runtime: 'host' },
      'Select',
      'agy-b'
    )
    expect(cc.select).toHaveBeenCalledWith({
      sessionId: SESSION,
      route: null,
      nativeModel: 'gemini-4-neon'
    })
  })

  it('repoints an Antigravity gateway route on a Claude session without clearing it', async () => {
    setActiveSession(SESSION, 'claude')
    const cc = installCcSwitch({
      route: {
        app: 'claude',
        providerId: 'antigravity-account:agy-a',
        model: 'claude-opus-4-6',
        effort: 'high'
      },
      canChange: true,
      canChangeOptions: true
    })

    await syncActiveSessionProviderAccountSwitch({ provider: 'antigravity', accountId: 'agy-b' })

    expect(cc.select).toHaveBeenCalledWith({
      sessionId: SESSION,
      route: {
        app: 'claude',
        providerId: 'antigravity-account:agy-b',
        model: 'claude-opus-4-6',
        effort: 'high'
      }
    })
  })

  it('leaves an unrelated provider session untouched', async () => {
    setActiveSession(SESSION, 'codex')
    const cc = installCcSwitch({
      route: { app: 'codex', providerId: 'account:acct-a', model: 'gpt-5.4' },
      canChange: true,
      canChangeOptions: true
    })
    const { result } = renderActiveHooks('codex')
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-a')
    )

    act(() => result.current.sidebar.handleSwitchAccount('claude', 'cl-acct-b'))
    await waitFor(() => expect(h.selectClaude).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(result.current.sidebar.isSwitching).toBe(false))
    act(() => result.current.sidebar.handleSwitchAccount('antigravity', 'agy-b'))
    await waitFor(() =>
      expect(h.callAntigravity).toHaveBeenCalledWith(
        { kind: 'local' },
        { runtime: 'host' },
        'Select',
        'agy-b'
      )
    )

    expect(cc.select).not.toHaveBeenCalled()
    expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-a')
  })

  it('does not force an API-key session onto a subscription account', async () => {
    setActiveSession(SESSION, 'codex')
    const apiProviderId = `ccs-${'a'.repeat(64)}`
    const cc = installCcSwitch({
      route: { app: 'codex', providerId: apiProviderId, model: 'gpt-5.4' },
      canChange: true,
      canChangeOptions: true
    })
    const { result } = renderActiveHooks('codex')
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe(apiProviderId)
    )

    act(() => result.current.sidebar.handleSwitchAccount('codex', 'acct-b'))
    await waitFor(() => expect(h.selectCodex).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(result.current.sidebar.isSwitching).toBe(false))

    expect(cc.select).not.toHaveBeenCalled()
    expect(result.current.composer.selection?.route?.providerId).toBe(apiProviderId)
  })

  it('queues a busy session switch and applies it on the next idle turn', async () => {
    setActiveSession(SESSION, 'codex')
    const cc = installCcSwitch({
      route: { app: 'codex', providerId: 'account:acct-a', model: 'gpt-5.4', effort: 'high' },
      canChange: false,
      canChangeOptions: true
    })
    const { result } = renderActiveHooks('codex')
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-a')
    )

    act(() => result.current.sidebar.handleSwitchAccount('codex', 'acct-b'))

    await waitFor(() => expect(h.selectCodex).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-b')
    )
    expect(cc.select).not.toHaveBeenCalled()
    await waitFor(() => expect(result.current.quota.accounts.codex?.accountId).toBe('acct-b'))

    cc.setCurrent({ ...cc.current(), canChange: true, canChangeOptions: true })
    act(() => {
      for (const callback of h.statusCallbacks.get(SESSION) ?? []) {
        callback()
      }
    })

    await waitFor(() => expect(cc.select).toHaveBeenCalledTimes(1))
    expect(cc.select).toHaveBeenCalledWith({
      sessionId: SESSION,
      route: {
        app: 'codex',
        providerId: 'account:acct-b',
        model: 'gpt-5.4',
        effort: 'high'
      }
    })
    expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-b')
  })

  it('updates a pending draft launch route after it publishes', async () => {
    setActiveSession(SESSION, 'codex')
    h.launchStates.set(SESSION, {
      cancelled: false,
      visibilityUnknown: false,
      callers: { outcome: 'pending' },
      intent: {
        sessionId: SESSION,
        agent: 'codex',
        params: {
          ccSwitchRoute: {
            app: 'codex',
            providerId: 'account:acct-a',
            model: 'gpt-5.4',
            effort: 'high'
          }
        }
      }
    })
    const cc = installCcSwitch({
      route: { app: 'codex', providerId: 'account:acct-a', model: 'gpt-5.4', effort: 'high' },
      canChange: true,
      canChangeOptions: true
    })
    const { result } = renderActiveHooks('codex')
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-a')
    )

    act(() => result.current.sidebar.handleSwitchAccount('codex', 'acct-b'))

    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-b')
    )
    expect(result.current.composer.selection?.route?.model).toBe('gpt-5.4')
    expect(result.current.composer.selection?.route?.effort).toBe('high')
    expect(cc.select).not.toHaveBeenCalled()

    const launch = h.launchStates.get(SESSION) as {
      callers: { outcome: string }
    }
    launch.callers.outcome = 'published'
    act(() => {
      for (const listener of h.launchListeners) {
        listener([SESSION])
      }
    })

    await waitFor(() => expect(cc.select).toHaveBeenCalledTimes(1))
    expect(cc.select).toHaveBeenCalledWith({
      sessionId: SESSION,
      route: {
        app: 'codex',
        providerId: 'account:acct-b',
        model: 'gpt-5.4',
        effort: 'high'
      }
    })
    expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-b')
  })

  it('keeps forward sync live without looping', async () => {
    setActiveSession(SESSION, 'codex')
    const cc = installCcSwitch({
      route: { app: 'codex', providerId: 'account:acct-a', model: 'gpt-5.4' },
      canChange: true,
      canChangeOptions: true
    })
    const events: string[] = []
    const unsubscribe = subscribeProviderAccountSync((event) =>
      events.push(event.kind === 'account-switched' ? `switched:${event.provider}` : 'route')
    )
    const { result } = renderActiveHooks('codex')
    await waitFor(() =>
      expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-a')
    )
    await waitFor(() => expect(result.current.quota.accounts.codex?.accountId).toBe('acct-a'))

    await act(async () => {
      await result.current.composer.select({
        app: 'codex',
        providerId: 'account:acct-b',
        model: 'gpt-5.4',
        effort: 'high'
      })
    })

    expect(result.current.composer.selection?.route?.providerId).toBe('account:acct-b')
    await waitFor(() => expect(result.current.quota.accounts.codex?.accountId).toBe('acct-b'))
    expect(cc.select).toHaveBeenCalledTimes(1)
    expect(events).toEqual(['route'])
    await act(async () => {})
    expect(events).toEqual(['route'])
    unsubscribe()
  })

  it('maps sidebar account entries to CC Switch provider ids', () => {
    expect(targetProviderIdForAccount('codex', 'acct-b')).toBe('account:acct-b')
    expect(targetProviderIdForAccount('claude', 'claude-system-default')).toBe('account:system')
    expect(targetProviderIdForAccount('antigravity', 'agy-b')).toBe('antigravity-account:agy-b')
  })
})

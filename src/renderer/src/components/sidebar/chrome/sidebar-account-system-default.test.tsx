// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const h = vi.hoisted(() => ({
  controller: null as Record<string, unknown> | null,
  antigravityAccounts: null as Record<string, unknown> | null
}))

vi.mock('@/components/status-bar/composition/use-status-bar-controller', () => ({
  useStatusBarController: () => h.controller
}))

vi.mock('@/lib/window-activity/use-now', () => ({
  useNow: () => 1_700_000_000_000
}))

vi.mock('@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client', () => ({
  callAntigravityAccounts: vi.fn(async () => h.antigravityAccounts)
}))

import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'

function reading(provider: 'codex' | 'claude'): ProviderRateLimits {
  return {
    provider,
    status: 'ok',
    session: { usedPercent: 24, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: 57, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null,
    usageMetadata: { source: 'oauth', authProvenance: 'system' }
  }
}

function signedOut(provider: 'codex' | 'claude'): ProviderRateLimits {
  return provider === 'codex'
    ? {
        provider,
        status: 'unavailable',
        session: null,
        weekly: null,
        updatedAt: 1,
        error: 'Codex not signed in'
      }
    : {
        provider,
        status: 'unavailable',
        session: null,
        weekly: null,
        updatedAt: 1,
        error: 'No subscription plan — API key billing',
        usageMetadata: { failureKind: 'missing-credentials', attemptedSources: [] }
      }
}

function setController(
  accountProviders: ProviderRateLimits[],
  rateLimits = createEmptyRateLimitState()
): void {
  h.controller = {
    accountProviders,
    ownerUsage: {
      owner: { target: { kind: 'local' } },
      rateLimits
    },
    isRefreshing: false,
    handleRefresh: vi.fn(),
    handleOpenProviderAccounts: vi.fn()
  }
}

function installAccountsApi(names: Partial<Record<'codex' | 'claude', string>> = {}): void {
  Object.assign(window, {
    api: {
      preflight: {},
      ccSwitch: {
        selection: vi.fn(async () => ({ route: null, nativeAccount: null })),
        accounts: vi.fn(async (app: 'codex' | 'claude') => [
          {
            id: 'account:system',
            name: names[app] ?? (app === 'codex' ? 'ChatGPT' : 'Claude'),
            current: true,
            models: []
          }
        ])
      }
    }
  })
}

beforeEach(() => {
  h.controller = null
  installAccountsApi()
  useAppStore.setState({
    settings: {
      codexManagedAccounts: [],
      claudeManagedAccounts: [],
      opencodeSessionCookie: ''
    },
    fetchSettings: vi.fn(async () => {}),
    fetchInactiveCodexAccountUsage: vi.fn(async () => {}),
    fetchInactiveClaudeAccountUsage: vi.fn(async () => {})
  } as never)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  h.controller = null
  h.antigravityAccounts = null
  Reflect.deleteProperty(window, 'api')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('sidebar account card with signed-in system default accounts', () => {
  it('shows the Codex group and account card when no managed accounts exist but system default Codex is signed in', async () => {
    const codex = reading('codex')
    setController([codex], createEmptyRateLimitState({ codex }))
    installAccountsApi({ codex: 'c1762035794@example.com' })

    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')
    expect(trigger).not.toBeNull()
    await waitFor(() => expect(trigger?.title).toContain('c1762035794@example.com'))

    fireEvent.click(trigger!)
    expect(document.querySelectorAll('[data-account-provider]')).toHaveLength(1)
    expect(document.querySelector('[data-account-provider="codex"]')).not.toBeNull()
    expect(
      document.querySelector('[data-sidebar-account-card="codex-system-default"]')
    ).not.toBeNull()
  })

  it('shows the Claude group and account card when no managed accounts exist but system default Claude is signed in', async () => {
    const claude = reading('claude')
    setController([claude], createEmptyRateLimitState({ claude }))
    installAccountsApi({ claude: 'claude-system@example.com' })

    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')
    expect(trigger).not.toBeNull()
    await waitFor(() => expect(trigger?.title).toContain('claude-system@example.com'))

    fireEvent.click(trigger!)
    expect(document.querySelectorAll('[data-account-provider]')).toHaveLength(1)
    expect(document.querySelector('[data-account-provider="claude"]')).not.toBeNull()
    expect(
      document.querySelector('[data-sidebar-account-card="claude-system-default"]')
    ).not.toBeNull()
  })

  it('hides Codex when no managed account exists and system default Codex is signed out', () => {
    const codex = signedOut('codex')
    setController([codex], createEmptyRateLimitState({ codex }))

    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-account-switcher]')).toBeNull()
  })

  it('hides the whole card when no provider has managed accounts or a signed-in system default', () => {
    const codex = signedOut('codex')
    const claude = signedOut('claude')
    setController([codex, claude], createEmptyRateLimitState({ codex, claude }))

    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-account-switcher]')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('picks the tightest-quota provider when no session is active, follows active session agent switches, and shows all providers in L1', async () => {
    const codex: ProviderRateLimits = {
      provider: 'codex',
      status: 'ok',
      session: { usedPercent: 82, windowMinutes: 300, resetsAt: null, resetDescription: null },
      weekly: { usedPercent: 40, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
      updatedAt: 1,
      error: null,
      usageMetadata: { source: 'oauth', authProvenance: 'system' }
    }
    const claude: ProviderRateLimits = {
      provider: 'claude',
      status: 'ok',
      session: { usedPercent: 30, windowMinutes: 300, resetsAt: null, resetDescription: null },
      weekly: { usedPercent: 20, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
      updatedAt: 1,
      error: null,
      usageMetadata: { source: 'oauth', authProvenance: 'system' }
    }
    const antigravity: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      buckets: [
        {
          name: 'Gemini 3 Pro 5h',
          usedPercent: 10,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        }
      ],
      updatedAt: 1,
      error: null
    }
    h.antigravityAccounts = {
      accounts: [{ id: 'agy-1', email: 'agy@example.com' }],
      activeAccountId: 'agy-1',
      selectedAccountId: 'agy-1',
      currentAccount: { email: 'agy@example.com' }
    }
    setController(
      [claude, codex, antigravity],
      createEmptyRateLimitState({ claude, codex, antigravity })
    )
    installAccountsApi({ codex: 'codex@example.com', claude: 'claude@example.com' })

    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )

    // No active session -> tightest remaining quota (Codex 18% < Claude 70% < Antigravity 90%).
    await waitFor(() => {
      const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')!
      expect(trigger.getAttribute('aria-label')).toContain('18%')
      expect(container.querySelectorAll('[data-sidebar-account-switcher]')).toHaveLength(3)
      expect(trigger.title).toContain('Codex · codex@example.com')
    })

    // Switch active session to Claude -> pill follows Claude (70%).
    act(() => {
      useAppStore.setState({
        activeWorktreeId: 'wt-1',
        activeTabId: 'tab-claude',
        groupsByWorktree: { 'wt-1': [{ id: 'g-1', activeTabId: 'tab-claude' }] },
        activeGroupIdByWorktree: { 'wt-1': 'g-1' },
        unifiedTabsByWorktree: {
          'wt-1': [
            {
              id: 'tab-claude',
              contentType: 'agent-session',
              entityId: 'sess-claude',
              agentSessionAgent: 'claude'
            },
            {
              id: 'tab-codex',
              contentType: 'agent-session',
              entityId: 'sess-codex',
              agentSessionAgent: 'codex'
            },
            {
              id: 'tab-agy',
              contentType: 'agent-session',
              entityId: 'sess-agy',
              agentSessionAgent: 'antigravity'
            }
          ]
        }
      } as never)
    })
    await waitFor(() => {
      const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')!
      expect(trigger.getAttribute('aria-label')).toContain('70%')
      expect(trigger.title).toContain('Claude · claude@example.com')
    })

    // Switch active session to Antigravity -> pill follows Antigravity (90%).
    act(() => {
      useAppStore.setState({
        activeTabId: 'tab-agy',
        groupsByWorktree: { 'wt-1': [{ id: 'g-1', activeTabId: 'tab-agy' }] }
      } as never)
    })
    await waitFor(() => {
      const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')!
      expect(trigger.getAttribute('aria-label')).toContain('90%')
      expect(trigger.title).toContain('Antigravity · agy@example.com')
    })

    // Hover L1 summary card -> displays all three providers simultaneously.
    vi.useFakeTimers()
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')!
    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(180)
    })
    const card = document.querySelector('[data-sidebar-quota-summary-card]')!
    expect(card).not.toBeNull()
    expect(card.querySelector('[data-sidebar-quota-provider="claude"]')?.textContent).toContain(
      'claude@example.com'
    )
    expect(card.querySelector('[data-sidebar-quota-provider="codex"]')?.textContent).toContain(
      'codex@example.com'
    )
    expect(
      card.querySelector('[data-sidebar-quota-provider="antigravity"]')?.textContent
    ).toContain('agy@example.com')
  })
})

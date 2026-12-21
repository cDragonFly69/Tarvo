// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const h = vi.hoisted(() => ({
  controller: null as Record<string, unknown> | null
}))

vi.mock('@/components/status-bar/composition/use-status-bar-controller', () => ({
  useStatusBarController: () => h.controller
}))

vi.mock('@/lib/window-activity/use-now', () => ({
  useNow: () => 1_700_000_000_000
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
  h.controller = null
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
})

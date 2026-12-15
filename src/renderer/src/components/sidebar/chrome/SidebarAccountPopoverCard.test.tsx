// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import { resolveAccountListMaxHeight, SidebarAccountPopoverCard } from './SidebarAccountPopoverCard'
import { openSettingsFromAccountMenu } from './sidebar-account-navigation'

const reading: ProviderRateLimits = {
  provider: 'codex',
  status: 'ok',
  session: { usedPercent: 32, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: 18, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: 1,
  error: null
}

function entry(id: string, email: string, isActive = false): ProviderQuotaAccountEntry {
  return {
    id,
    label: email,
    isActive,
    canSwitch: !isActive,
    rateLimits: { ...reading, planType: 'Pro' }
  }
}

const shared = {
  providers: [reading],
  activeProvider: 'codex' as const,
  now: 1_700_000_000_000,
  isRefreshing: false,
  isSwitching: false,
  onSelectProvider: () => {},
  onRefresh: () => {},
  onSwitchAccount: () => {},
  onAddAccount: () => {}
}

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function renderCard(
  accounts: ProviderQuotaAccountEntry[],
  onOpenSettings = vi.fn(),
  onOpenUpdates = vi.fn()
) {
  render(
    <TooltipProvider>
      <SidebarAccountPopoverCard
        {...shared}
        providerAccounts={accounts}
        currentAccount={accounts[0]!}
        onOpenSettings={onOpenSettings}
        onOpenEnvironment={() => {}}
        onOpenAbout={() => {}}
        onOpenUpdates={onOpenUpdates}
      />
    </TooltipProvider>
  )
  return onOpenSettings
}

describe('SidebarAccountPopoverCard (Codex-like account menu)', () => {
  it('renders the top account block plus pet, environment, updates, about, and settings entries', () => {
    const accounts = [entry('system', 'me@example.com', true)]
    const onOpenSettings = renderCard(accounts)

    const top = document.querySelector('[data-account-menu-switch-trigger]')
    expect(top?.textContent).toContain('me')
    expect(top?.textContent).toContain('me@example.com')
    expect(top?.textContent).toContain('5h')
    expect(top?.textContent).toContain('68%')

    expect(screen.getByText('隐藏 Tavro 宠物')).toBeTruthy()
    expect(screen.getByText('环境检测')).toBeTruthy()
    expect(screen.getByText('检查更新')).toBeTruthy()
    expect(screen.getByText('关于 Tavro')).toBeTruthy()
    expect(document.querySelector('[data-account-menu-hint="settings"]')?.textContent).toContain(
      ','
    )

    fireEvent.click(document.querySelector('[data-account-menu-item="settings"]')!)
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('opens the update center from the check-updates row and shows cached CLI update count', () => {
    useAppStore.setState({
      agentCliUpdates: new Map([
        [
          '',
          {
            updates: [
              {
                agent: 'claude',
                installedVersion: '1.0.0',
                latestVersion: '2.0.0',
                command: 'claude update',
                runnable: true
              }
            ],
            runs: {}
          }
        ]
      ])
    } as never)
    const onOpenUpdates = vi.fn()
    renderCard([entry('system', 'me@example.com', true)], vi.fn(), onOpenUpdates)
    const row = document.querySelector('[data-account-menu-item="updates"]')!
    expect(row.querySelector('[data-account-menu-hint="updates"]')?.textContent).toContain('1')
    expect(row.querySelector('.rounded-full.bg-primary')).not.toBeNull()
    fireEvent.click(row)
    expect(onOpenUpdates).toHaveBeenCalledTimes(1)
  })

  it('switches to the full account/quota view and expands naturally for up to 4 accounts', () => {
    const accounts = [
      entry('a', 'a@example.com', true),
      entry('b', 'b@example.com'),
      entry('c', 'c@example.com'),
      entry('d', 'd@example.com')
    ]
    renderCard(accounts)
    fireEvent.click(document.querySelector('[data-account-menu-switch-trigger]')!)

    const list = document.querySelector<HTMLElement>('[data-sidebar-account-list]')!
    expect(list.getAttribute('data-account-list-scrollable')).toBe('false')
    expect(list.style.maxHeight).toBe('')
    expect(list.className).not.toContain('overflow-y-auto')
    expect(document.querySelectorAll('[data-sidebar-account-card]')).toHaveLength(4)
    expect(resolveAccountListMaxHeight(4)).toBeNull()

    // Low quota warning stays visible in the account list.
    const low = entry('low', 'low@example.com')
    low.rateLimits = {
      ...low.rateLimits,
      session: { usedPercent: 98, windowMinutes: 300, resetsAt: null, resetDescription: null }
    }
    cleanup()
    renderCard([low])
    fireEvent.click(document.querySelector('[data-account-menu-switch-trigger]')!)
    expect(screen.getByText(/2% left|剩余 2%/)).toBeTruthy()
  })

  it('caps the account list at exactly four cards and scrolls when there are more than 4', () => {
    const accounts = Array.from({ length: 6 }, (_, index) =>
      entry(`id-${index}`, `user${index}@example.com`, index === 0)
    )
    renderCard(accounts)
    fireEvent.click(document.querySelector('[data-account-menu-switch-trigger]')!)

    const list = document.querySelector<HTMLElement>('[data-sidebar-account-list]')!
    expect(list.getAttribute('data-account-list-scrollable')).toBe('true')
    expect(list.className).toContain('overflow-y-auto')
    expect(list.style.maxHeight).toBe('402px')
    expect(resolveAccountListMaxHeight(5)).toBe(402)
    // All cards stay in the DOM for internal scrolling.
    expect(document.querySelectorAll('[data-sidebar-account-card]')).toHaveLength(6)

    // Back returns to the Codex-like menu.
    fireEvent.click(document.querySelector('[data-account-switch-back]')!)
    expect(document.querySelector('[data-account-menu-switch-trigger]')).not.toBeNull()
  })

  it('opens Settings on the general home pane so the account card and quick entries share the first screen', () => {
    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    useAppStore.setState({ openSettingsPage, openSettingsTarget } as never)
    openSettingsFromAccountMenu()
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'general', repoId: null })
  })

  it('shows an empty notice in the account switch view when no accounts are available', () => {
    render(
      <TooltipProvider>
        <SidebarAccountPopoverCard
          {...shared}
          providers={[]}
          providerAccounts={[]}
          currentAccount={{
            id: 'tavro',
            label: 'Tavro',
            isActive: true,
            rateLimits: {
              provider: 'codex',
              status: 'idle',
              session: null,
              weekly: null,
              updatedAt: 0,
              error: null
            }
          }}
          onOpenSettings={() => {}}
          onOpenEnvironment={() => {}}
          onOpenAbout={() => {}}
        />
      </TooltipProvider>
    )
    fireEvent.click(document.querySelector('[data-account-menu-switch-trigger]')!)
    expect(document.querySelector('[data-sidebar-account-empty]')?.textContent).toContain(
      '暂无可用账号'
    )
  })

  it('toggles the Tavro pet setting from the menu row', async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({ updateSettings } as never)
    renderCard([entry('system', 'me@example.com', true)])
    await act(async () => {
      fireEvent.click(document.querySelector('[data-account-menu-item="pet"]')!)
    })
    expect(updateSettings).toHaveBeenCalledWith({ nativeChatPixelCompanion: false })
  })
})

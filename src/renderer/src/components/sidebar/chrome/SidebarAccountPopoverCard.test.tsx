// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import { SidebarAccountPopoverCard } from './SidebarAccountPopoverCard'
import { SidebarAccountMenuContent } from './SidebarAccountMenuContent'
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
  onOpenUpdates = vi.fn(),
  menu = false
) {
  render(
    <TooltipProvider>
      {menu ? (
        <SidebarAccountMenuContent
          onOpenSettings={onOpenSettings}
          onOpenEnvironment={() => {}}
          onOpenAbout={() => {}}
          onOpenUpdates={onOpenUpdates}
        />
      ) : (
        <SidebarAccountPopoverCard {...shared} accountsByProvider={{ codex: accounts }} />
      )}
    </TooltipProvider>
  )
  return onOpenSettings
}

describe('SidebarAccountPopoverCard (Codex-like account menu)', () => {
  it('shows only provider groups with added accounts, expands them by default, toggles headers, and routes switches', () => {
    const onSwitchAccount = vi.fn()
    const providers = (['antigravity', 'codex', 'claude', 'kimi'] as const).map((provider) => ({
      ...reading,
      provider
    }))
    render(
      <TooltipProvider>
        <SidebarAccountPopoverCard
          {...shared}
          providers={providers}
          accountsByProvider={{
            codex: [entry('me', 'me', true)],
            claude: [entry('other', 'other')]
          }}
          onSwitchAccount={onSwitchAccount}
        />
      </TooltipProvider>
    )
    const headers = Array.from(document.querySelectorAll('[data-account-provider]'))
    expect(headers.map((header) => header.getAttribute('data-account-provider'))).toEqual([
      'codex',
      'claude'
    ])
    expect(headers.map((header) => header.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    expect(document.querySelectorAll('[data-sidebar-account-card]')).toHaveLength(2)

    fireEvent.click(headers[0])
    expect(headers[0].getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-sidebar-account-card="me"]')).toBeNull()
    expect(document.querySelector('[data-sidebar-account-card="other"]')).not.toBeNull()

    fireEvent.click(headers[0])
    expect(headers[0].getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-sidebar-account-card="me"]')).not.toBeNull()

    fireEvent.click(headers[1])
    expect(headers[1].getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('other')).toBeNull()
    fireEvent.click(headers[1])
    fireEvent.click(screen.getByText('other'))
    expect(onSwitchAccount).toHaveBeenCalledWith('claude', 'other')
  })

  it('omits empty provider groups and lets Add account choose any addable provider', () => {
    const onAddAccount = vi.fn()
    const providers = (['antigravity', 'codex', 'claude', 'kimi', 'minimax', 'grok'] as const).map(
      (provider) => ({
        ...reading,
        provider
      })
    )
    render(
      <TooltipProvider>
        <SidebarAccountPopoverCard
          {...shared}
          providers={providers}
          accountsByProvider={{
            codex: [entry('me', 'me', true)],
            claude: [],
            minimax: []
          }}
          onAddAccount={onAddAccount}
        />
      </TooltipProvider>
    )
    const headers = Array.from(document.querySelectorAll('[data-account-provider]'))
    expect(headers.map((header) => header.getAttribute('data-account-provider'))).toEqual(['codex'])
    expect(document.querySelectorAll('[data-sidebar-account-card]')).toHaveLength(1)
    expect(document.querySelector('[data-sidebar-account-empty]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))
    const options = Array.from(document.querySelectorAll('[data-add-account-provider]'))
    expect(options.map((option) => option.getAttribute('data-add-account-provider'))).toEqual([
      'claude',
      'codex',
      'antigravity',
      'opencode-go',
      'minimax',
      'grok',
      'cursor',
      'zcode'
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Add Claude Account' }))
    expect(onAddAccount).toHaveBeenCalledWith('claude')
  })

  it('keeps Codex and Antigravity expanded together without flex-shrinking cards or adding a second scroll area', () => {
    const providers = (['codex', 'antigravity'] as const).map((provider) => ({
      ...reading,
      provider
    }))
    const codexAccounts = [
      entry('codex-a', 'codex-a@example.com', true),
      entry('codex-b', 'codex-b@example.com')
    ]
    const antigravityAccounts: ProviderQuotaAccountEntry[] = Array.from(
      { length: 7 },
      (_, index) => ({
        ...entry(`ag-${index}`, `ag-${index}@example.com`, index === 0),
        rateLimits: { ...reading, provider: 'antigravity' }
      })
    )
    const { container } = render(
      <TooltipProvider>
        <SidebarAccountPopoverCard
          {...shared}
          providers={providers}
          activeProvider="codex"
          accountsByProvider={{
            codex: codexAccounts,
            antigravity: antigravityAccounts
          }}
        />
      </TooltipProvider>
    )

    const headers = Array.from(document.querySelectorAll('[data-account-provider]'))
    expect(headers.map((header) => header.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    const scrollAreas = container.querySelectorAll('.overflow-y-auto, .overflow-y-scroll')
    expect(scrollAreas).toHaveLength(1)
    expect(scrollAreas[0].className).toContain('flex-col')
    expect(scrollAreas[0].querySelectorAll('[data-sidebar-account-card]')).toHaveLength(9)
    const sections = Array.from(scrollAreas[0].querySelectorAll('section'))
    expect(sections).toHaveLength(2)
    for (const section of sections) {
      expect(section.className).toContain('shrink-0')
    }
    const lists = Array.from(document.querySelectorAll('[data-sidebar-account-list]'))
    expect(lists).toHaveLength(2)
    for (const list of lists) {
      expect(list.className).toContain('shrink-0')
    }
    for (const card of document.querySelectorAll('[data-sidebar-account-card]')) {
      expect(card.className).toContain('shrink-0')
    }
  })
  it('renders the signed-out prompt plus Preferences first, then pet, environment, updates, and about entries', () => {
    const accounts = [entry('system', 'me@example.com', true)]
    const onOpenSettings = renderCard(accounts, vi.fn(), vi.fn(), true)

    expect(document.querySelector('[data-account-menu-switch-trigger]')).toBeNull()
    expect(
      document.querySelector('[data-sidebar-tavro-account-signed-out]')?.textContent
    ).toContain('Not signed in to Tavro')
    expect(document.querySelector('[data-account-menu-sign-in]')).not.toBeNull()
    expect(screen.getByText('Hide Tavro Pet')).toBeTruthy()
    expect(screen.getByText('Environment check')).toBeTruthy()
    expect(screen.getByText('Check for updates')).toBeTruthy()
    expect(screen.getByText('About Tavro')).toBeTruthy()
    expect(document.querySelector('[data-account-menu-item="settings"]')?.textContent).toContain(
      'Preferences'
    )
    expect(
      document.querySelector('[data-account-menu-item="settings"]')?.textContent
    ).not.toContain('偏好设置')
    expect(document.querySelector('[data-account-menu-hint="settings"]')?.textContent).toContain(
      ','
    )
    expect(document.querySelector('[data-account-menu-item="sign-out"]')).toBeNull()
    expect(
      Array.from(document.querySelectorAll('[data-account-menu-item]')).map((item) =>
        item.getAttribute('data-account-menu-item')
      )
    ).toEqual(['add-account', 'settings', 'pet', 'environment', 'updates', 'about'])
    expect(document.querySelector('[data-account-menu-item="add-account"]')?.textContent).toContain(
      'Add account'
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
    renderCard([entry('system', 'me@example.com', true)], vi.fn(), onOpenUpdates, true)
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

    const list = document.querySelector<HTMLElement>('[data-sidebar-account-list]')!
    expect(list.style.maxHeight).toBe('')
    expect(list.className).not.toContain('overflow-y-auto')
    expect(document.querySelectorAll('[data-sidebar-account-card]')).toHaveLength(4)

    // Low quota warning stays visible in the account list.
    const low = entry('low', 'low@example.com')
    low.rateLimits = {
      ...low.rateLimits,
      session: { usedPercent: 98, windowMinutes: 300, resetsAt: null, resetDescription: null }
    }
    cleanup()
    renderCard([low])
    expect(screen.getByText(/2% left|剩余 2%/)).toBeTruthy()
  })

  it('keeps all seven Antigravity cards in the provider accordion scroll area', () => {
    const provider = 'antigravity'
    const accounts: ProviderQuotaAccountEntry[] = Array.from({ length: 7 }, (_, index) => ({
      ...entry(`id-${index}`, `user${index}@example.com`, index === 0),
      rateLimits: { ...reading, provider }
    }))
    const { container } = render(
      <TooltipProvider>
        <SidebarAccountPopoverCard
          {...shared}
          providers={[{ ...reading, provider }]}
          activeProvider={provider}
          accountsByProvider={{ antigravity: accounts }}
        />
      </TooltipProvider>
    )
    const scrollAreas = container.querySelectorAll('.overflow-y-auto, .overflow-y-scroll')
    expect(scrollAreas).toHaveLength(1)
    expect(scrollAreas[0].querySelector('[data-account-provider]')).toBeTruthy()
    expect(scrollAreas[0].querySelectorAll('[data-sidebar-account-card]')).toHaveLength(7)
    expect(
      container.querySelector<HTMLElement>('[data-sidebar-account-list]')!.style.maxHeight
    ).toBe('')

    expect(document.querySelector('[data-account-switch-back]')).toBeNull()
    expect(document.querySelector('[data-sidebar-settings-menu]')).toBeNull()
  })

  it('opens Settings on the AI provider accounts pane from the Add account row', () => {
    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    useAppStore.setState({ openSettingsPage, openSettingsTarget } as never)
    renderCard([entry('system', 'me@example.com', true)], vi.fn(), vi.fn(), true)
    fireEvent.click(document.querySelector('[data-account-menu-item="add-account"]')!)
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'accounts', repoId: null })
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
        <SidebarAccountPopoverCard {...shared} providers={[]} accountsByProvider={{}} />
      </TooltipProvider>
    )
    expect(document.querySelector('[data-sidebar-account-empty]')?.textContent).toContain(
      '暂无可用账号'
    )
  })

  it('toggles the Tavro pet setting from the menu row', async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({ updateSettings } as never)
    renderCard([entry('system', 'me@example.com', true)], vi.fn(), vi.fn(), true)
    await act(async () => {
      fireEvent.click(document.querySelector('[data-account-menu-item="pet"]')!)
    })
    expect(updateSettings).toHaveBeenCalledWith({ nativeChatPixelCompanion: false })
  })
})

function weeklyAccount(
  id: string,
  weeklyUsedPercent: number | null,
  isActive = false,
  sessionUsedPercent = 10
): ProviderQuotaAccountEntry {
  const limits: ProviderRateLimits = {
    provider: 'codex',
    status: weeklyUsedPercent === null ? 'idle' : 'ok',
    session:
      weeklyUsedPercent === null
        ? null
        : {
            usedPercent: sessionUsedPercent,
            windowMinutes: 300,
            resetsAt: null,
            resetDescription: null
          },
    weekly:
      weeklyUsedPercent === null
        ? null
        : {
            usedPercent: weeklyUsedPercent,
            windowMinutes: 10080,
            resetsAt: null,
            resetDescription: null
          },
    updatedAt: weeklyUsedPercent === null ? 0 : 1,
    error: null
  }
  return {
    id,
    label: `${id}@example.com`,
    isActive,
    canSwitch: !isActive,
    rateLimits: limits
  }
}

function openSwitchView(accounts: ProviderQuotaAccountEntry[]) {
  renderCard(accounts)
}

describe('sidebar account switch view weekly quota ordering', () => {
  it('pins the active account, sorts available accounts by weekly remaining, and sinks exhausted ones below a red group divider', () => {
    openSwitchView([
      weeklyAccount('zero', 100),
      weeklyAccount('low', 99),
      weeklyAccount('active', 60, true),
      weeklyAccount('high', 10)
    ])

    const list = document.querySelector('[data-sidebar-account-list]')!
    expect(
      Array.from(list.children).map(
        (child) =>
          child.getAttribute('data-sidebar-account-card') ??
          (child.hasAttribute('data-weekly-exhausted-divider') ? 'divider' : 'unknown')
      )
    ).toEqual(['active', 'high', 'low', 'divider', 'zero'])

    const divider = document.querySelector('[data-weekly-exhausted-divider]')!
    expect(divider.getAttribute('data-weekly-exhausted-count')).toBe('1')
    expect(divider.textContent).toMatch(/每周额度已耗尽（1）|Weekly quota exhausted \(1\)/)

    const zero = document.querySelector('[data-sidebar-account-card="zero"]')!
    expect(zero.getAttribute('data-weekly-quota-status')).toBe('exhausted')
    expect(zero.querySelector('[data-weekly-exhausted-badge]')?.textContent).toMatch(
      /每周已耗尽|Weekly exhausted/
    )
    expect(zero.querySelector('[data-weekly-exhausted-badge] .bg-current')).not.toBeNull()
    expect(zero.querySelector('[data-weekly-quota-tone="exhausted"]')).not.toBeNull()
    expect(zero.querySelector('[data-weekly-quota-track="exhausted"]')).not.toBeNull()
    const zeroWeeklyFill = zero.querySelector<HTMLElement>(
      '[data-weekly-quota-track="exhausted"] > div'
    )!
    expect(zeroWeeklyFill.style.width).toBe('0%')

    const low = document.querySelector('[data-sidebar-account-card="low"]')!
    expect(low.getAttribute('data-weekly-quota-status')).toBe('low')
    expect(low.querySelector('[data-weekly-low-badge]')?.textContent).toMatch(/余量低|Low quota/)
    expect(low.querySelector('[data-weekly-quota-tone="low"]')).not.toBeNull()

    const high = document.querySelector('[data-sidebar-account-card="high"]')!
    expect(high.getAttribute('data-weekly-quota-status')).toBe('normal')
    expect(high.querySelector('[data-weekly-exhausted-badge]')).toBeNull()
    expect(high.querySelector('[data-weekly-low-badge]')).toBeNull()
  })

  it('keeps the exhausted badge and active check on an exhausted active account below the divider', () => {
    openSwitchView([weeklyAccount('active-zero', 100, true), weeklyAccount('available', 10)])

    const list = document.querySelector('[data-sidebar-account-list]')!
    expect(
      Array.from(list.children).map(
        (child) =>
          child.getAttribute('data-sidebar-account-card') ??
          (child.hasAttribute('data-weekly-exhausted-divider') ? 'divider' : 'unknown')
      )
    ).toEqual(['available', 'divider', 'active-zero'])
    const activeZero = document.querySelector('[data-sidebar-account-card="active-zero"]')!
    expect(activeZero.getAttribute('data-weekly-quota-status')).toBe('exhausted')
    expect(activeZero.querySelector('[data-weekly-exhausted-badge]')).not.toBeNull()
    expect(activeZero.querySelector('svg')).not.toBeNull()
    expect(activeZero.className).toContain('border-destructive/30')
  })

  it('never marks accounts without quota data as exhausted', () => {
    openSwitchView([weeklyAccount('unknown', null, true), weeklyAccount('other', null)])

    expect(document.querySelector('[data-weekly-exhausted-divider]')).toBeNull()
    expect(document.querySelector('[data-weekly-exhausted-badge]')).toBeNull()
    const cards = document.querySelectorAll('[data-sidebar-account-card]')
    expect(Array.from(cards).map((card) => card.getAttribute('data-weekly-quota-status'))).toEqual([
      'normal',
      'normal'
    ])
  })

  it('handles all-exhausted and all-available account lists', () => {
    openSwitchView([weeklyAccount('a', 100, true), weeklyAccount('b', 100)])
    let list = document.querySelector('[data-sidebar-account-list]')!
    expect(
      Array.from(list.children).map(
        (child) =>
          child.getAttribute('data-sidebar-account-card') ??
          (child.hasAttribute('data-weekly-exhausted-divider') ? 'divider' : 'unknown')
      )
    ).toEqual(['divider', 'a', 'b'])
    expect(
      document
        .querySelector('[data-weekly-exhausted-divider]')
        ?.getAttribute('data-weekly-exhausted-count')
    ).toBe('2')

    cleanup()
    openSwitchView([weeklyAccount('a', 10, true), weeklyAccount('b', 40)])
    list = document.querySelector('[data-sidebar-account-list]')!
    expect(document.querySelector('[data-weekly-exhausted-divider]')).toBeNull()
    expect(
      Array.from(list.children).map((child) => child.getAttribute('data-sidebar-account-card'))
    ).toEqual(['a', 'b'])
  })

  it('does not stack low-quota styling or badge onto a 0% exhausted account', () => {
    openSwitchView([weeklyAccount('zero', 100, true, 100)])
    const zero = document.querySelector('[data-sidebar-account-card="zero"]')!
    expect(zero.getAttribute('data-weekly-quota-status')).toBe('exhausted')
    expect(zero.querySelector('[data-low-quota-badge]')).toBeNull()
    expect(zero.className).not.toContain('opacity-65')
  })
})

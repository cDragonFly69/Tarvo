// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const mockState = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }))

const fallbackReading: ProviderRateLimits = {
  provider: 'codex',
  status: 'idle',
  session: null,
  weekly: null,
  updatedAt: 0,
  error: null
}

vi.mock('./use-sidebar-account-switcher', () => ({
  useSidebarAccountSwitcher: (setOpen: (open: boolean) => void) => ({
    ...mockState.current,
    handleOpenChange: setOpen
  })
}))

import SidebarToolbar from './SidebarToolbar'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'

function baseState(): Record<string, unknown> {
  return {
    open: false,
    now: 1_700_000_000_000,
    controller: null,
    providers: [],
    hasRoster: false,
    activeProvider: 'codex',
    accountsByProvider: {},
    currentAccount: {
      id: 'tavro',
      label: 'Tavro',
      isActive: true,
      canSwitch: false,
      rateLimits: fallbackReading
    },
    isRefreshing: false,
    isSwitching: false,
    handleOpenChange: vi.fn(),
    handleSwitchAccount: vi.fn(),
    handleRefresh: vi.fn()
  }
}

function rosterState(): Record<string, unknown> {
  const reading: ProviderRateLimits = {
    provider: 'codex',
    status: 'ok',
    session: { usedPercent: 24, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: 57, windowMinutes: 10080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null
  }
  const currentAccount = {
    id: 'codex-primary',
    label: '林舟 (lin@example.com)',
    isActive: true,
    canSwitch: true,
    rateLimits: reading
  }
  return {
    ...baseState(),
    hasRoster: true,
    providers: [reading],
    activeProvider: 'codex',
    accountsByProvider: { codex: [currentAccount] },
    currentAccount
  }
}

beforeEach(() => {
  Object.assign(window, { api: { preflight: {} } })
  mockState.current = baseState()
})

afterEach(async () => {
  cleanup()
  mockState.current = null
  await setRendererUiLanguage('en')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function installUpdaterApi(overrides: { check?: () => Promise<unknown> } = {}) {
  const check = vi.fn(overrides.check ?? (() => Promise.resolve(undefined)))
  const updater = {
    getVersion: vi.fn().mockResolvedValue('1.4.217'),
    check,
    download: vi.fn().mockResolvedValue(undefined),
    quitAndInstall: vi.fn().mockResolvedValue(undefined)
  }
  Object.assign(window, { api: { preflight: {}, updater } })
  return { updater, check }
}

function countOccurrences(text: string, needle: string): number {
  return text.split(needle).length - 1
}

function expectAnchoredUpdateCenter() {
  const center = document.querySelector('[data-agent-cli-update-center]')!
  expect(center).not.toBeNull()
  expect(document.querySelector('[data-update-center-popover]')).not.toBeNull()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull()
  expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull()
  expect(document.querySelectorAll('[data-agent-cli-update-center]')).toHaveLength(1)
  expect(countOccurrences(center.textContent ?? '', '更新中心')).toBe(1)
  return center
}

async function openUpdateCenterFromMenu() {
  const { container } = render(
    <TooltipProvider>
      <SidebarToolbar />
    </TooltipProvider>
  )
  fireEvent.click(container.querySelector('[data-sidebar-settings-button]')!)
  await act(async () => {
    fireEvent.click(document.querySelector('[data-account-menu-item="updates"]')!)
  })
  await waitFor(() =>
    expect(document.querySelector('[data-agent-cli-update-center]')).not.toBeNull()
  )
}

describe('SidebarAccountSwitcher check-updates flow', () => {
  it('opens the update center, triggers app + CLI checks, and shows checking feedback when no update is cached', async () => {
    const { check } = installUpdaterApi({ check: () => new Promise(() => {}) })
    const forceCheckAgentCliUpdates = vi.fn(() => new Promise<void>(() => {}))
    useAppStore.setState({ forceCheckAgentCliUpdates } as never)

    await openUpdateCenterFromMenu()

    expect(check).toHaveBeenCalledWith({})
    expect(forceCheckAgentCliUpdates).toHaveBeenCalledWith({ kind: 'local' })
    const center = expectAnchoredUpdateCenter()
    expect(center.querySelector('button[disabled] .animate-spin')).not.toBeNull()
    expect(document.querySelector('[data-sidebar-settings-menu]')).toBeNull()
  })

  it('opens the fine update icon panel as a non-modal anchored popover without a duplicate title', async () => {
    installUpdaterApi()
    const forceCheckAgentCliUpdates = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({
      updateStatus: { state: 'available', version: '2.1.0', changelog: null },
      forceCheckAgentCliUpdates,
      checkAgentCliUpdatesOnOpen: vi.fn().mockResolvedValue(undefined)
    } as never)
    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-update-icon]')!
    expect(trigger).not.toBeNull()
    await act(async () => {
      fireEvent.click(trigger)
    })
    await waitFor(() =>
      expect(document.querySelector('[data-agent-cli-update-center]')).not.toBeNull()
    )
    expectAnchoredUpdateCenter()
    expect(container.querySelector('[data-sidebar-settings-menu]')).toBeNull()
  })

  it('opens the existing update list immediately when a cached CLI update marks the menu with 1', async () => {
    installUpdaterApi()
    const forceCheckAgentCliUpdates = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({
      forceCheckAgentCliUpdates,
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

    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    fireEvent.click(container.querySelector('[data-sidebar-settings-button]')!)
    expect(document.querySelector('[data-account-menu-hint="updates"]')?.textContent).toContain('1')
    await act(async () => {
      fireEvent.click(document.querySelector('[data-account-menu-item="updates"]')!)
    })
    await waitFor(() =>
      expect(document.querySelector('[data-agent-cli-update-center]')).not.toBeNull()
    )
    expect(forceCheckAgentCliUpdates).toHaveBeenCalledWith({ kind: 'local' })
    const center = expectAnchoredUpdateCenter()
    expect(center.textContent).toContain('Claude Code')
    expect(center.textContent).toContain('2.0.0')
  })

  it('shows a visible failure message when the update check rejects', async () => {
    installUpdaterApi({ check: () => Promise.reject(new Error('updater offline')) })
    const forceCheckAgentCliUpdates = vi.fn().mockRejectedValue(new Error('cli offline'))
    useAppStore.setState({ forceCheckAgentCliUpdates } as never)

    await openUpdateCenterFromMenu()

    await waitFor(() =>
      expect(document.querySelector('[data-update-check-error]')?.textContent).toContain(
        'updater offline'
      )
    )
  })

  it('shows an application update error state inside the update center', async () => {
    installUpdaterApi()
    const forceCheckAgentCliUpdates = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({
      forceCheckAgentCliUpdates,
      updateStatus: { state: 'error', message: 'network down', userInitiated: true }
    } as never)

    await openUpdateCenterFromMenu()

    expect(document.querySelector('[data-update-app-state="error"]')).not.toBeNull()
    expect(document.querySelector('[data-update-app-error]')?.textContent).toContain('network down')
  })
})

function rosterStateWith(
  reading: ProviderRateLimits,
  accountOverrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const currentAccount = {
    id: 'codex-primary',
    label: '林舟 (lin@example.com)',
    isActive: true,
    canSwitch: true,
    rateLimits: reading,
    ...accountOverrides
  }
  return {
    ...rosterState(),
    providers: [reading],
    accountsByProvider: { codex: [currentAccount] },
    currentAccount
  }
}

function quotaWindow(usedPercent: number, windowMinutes: number) {
  return { usedPercent, windowMinutes, resetsAt: null, resetDescription: null }
}

function codexReading(
  sessionUsed: number | null,
  weeklyUsed: number | null,
  extra: Partial<ProviderRateLimits> = {}
): ProviderRateLimits {
  return {
    provider: 'codex',
    status: 'ok',
    session: sessionUsed === null ? null : quotaWindow(sessionUsed, 300),
    weekly: weeklyUsed === null ? null : quotaWindow(weeklyUsed, 10_080),
    updatedAt: 1,
    error: null,
    ...extra
  }
}

function renderSwitcher() {
  const utils = render(
    <TooltipProvider>
      <SidebarAccountSwitcher />
    </TooltipProvider>
  )
  const trigger = utils.container.querySelector<HTMLButtonElement>(
    '[data-sidebar-account-switcher]'
  )!
  return { ...utils, trigger }
}

describe('SidebarAccountSwitcher minimal account row', () => {
  it('renders the roster row with original avatar, name, dual quota bars and switch indicator without the ring or email line', () => {
    mockState.current = rosterState()
    const { trigger } = renderSwitcher()
    expect(trigger).not.toBeNull()
    expect(trigger.getAttribute('data-sidebar-account-fallback')).toBeNull()
    expect(trigger.getAttribute('title')).toBe('林舟 (lin@example.com)')
    expect(trigger.className).toContain('px-2.5 py-2')
    expect(trigger.textContent).toContain('林舟')
    expect(trigger.textContent).not.toContain('lin@example.com')
    expect(trigger.querySelector('[data-quota-ring-state]')).toBeNull()
    const arrow = trigger.querySelector('[data-sidebar-account-switch-indicator]')!
    expect(arrow.parentElement).toBe(
      trigger.querySelector('[data-sidebar-quota-bars]')?.parentElement
    )
    expect(arrow.parentElement?.className).toContain('flex items-center gap-2')
    // The provider avatar keeps its existing official styling.
    const avatar = trigger.querySelector('[aria-hidden].bg-sky-500\\/15')
    expect(avatar).not.toBeNull()
    expect(avatar?.textContent).toBe('林')
    expect(avatar?.className).not.toContain('rounded-lg')

    const bars = Array.from(trigger.querySelectorAll('[data-sidebar-quota-bar]'))
    expect(bars.map((bar) => bar.getAttribute('data-sidebar-quota-bar'))).toEqual([
      'short',
      'weekly'
    ])
    expect(bars.map((bar) => bar.querySelector('[data-sidebar-quota-label]')?.textContent)).toEqual(
      ['5h', 'Wk']
    )
    expect(
      bars.map((bar) => bar.querySelector('[data-sidebar-quota-percent]')?.textContent)
    ).toEqual(['76%', '43%'])
    expect(trigger.querySelector('[data-sidebar-quota-percent]')?.textContent).toBe('76%')
    expect(bars[0]?.getAttribute('data-sidebar-quota-tone')).toBe('normal')
    expect(bars[0]?.querySelector('[data-sidebar-quota-fill]')?.className).toContain(
      'bg-foreground'
    )
    expect(bars[1]?.querySelector('[data-sidebar-quota-fill]')?.className).toContain(
      'bg-muted-foreground'
    )
    const fillClasses = bars
      .map((bar) => bar.querySelector('[data-sidebar-quota-fill]')?.className ?? '')
      .join(' ')
    expect(fillClasses).not.toMatch(/emerald|green|sky|blue/)

    fireEvent.click(trigger)
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="pet"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="environment"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="updates"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="about"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')).toBeNull()
  })

  it('turns low (1-5%) bars and percentages amber, and exhausted (0%) bars red with an empty pale track', () => {
    mockState.current = rosterStateWith(codexReading(97, 95))
    const low = renderSwitcher()
    const lowBars = Array.from(low.trigger.querySelectorAll('[data-sidebar-quota-bar]'))
    expect(lowBars.map((bar) => bar.getAttribute('data-sidebar-quota-tone'))).toEqual([
      'low',
      'low'
    ])
    expect(
      lowBars.map((bar) => bar.querySelector('[data-sidebar-quota-percent]')?.textContent)
    ).toEqual(['3%', '5%'])
    for (const bar of lowBars) {
      expect(bar.querySelector('[data-sidebar-quota-fill]')?.className).toContain(
        'bg-status-warning'
      )
      expect(bar.querySelector('[data-sidebar-quota-percent]')?.className).toContain(
        'text-status-warning-text'
      )
    }
    cleanup()

    mockState.current = rosterStateWith(codexReading(100, 100))
    const exhausted = renderSwitcher()
    const exhaustedBars = Array.from(exhausted.trigger.querySelectorAll('[data-sidebar-quota-bar]'))
    expect(exhaustedBars.map((bar) => bar.getAttribute('data-sidebar-quota-tone'))).toEqual([
      'exhausted',
      'exhausted'
    ])
    for (const bar of exhaustedBars) {
      expect(bar.querySelector('[data-sidebar-quota-percent]')?.textContent).toBe('0%')
      expect(bar.querySelector('[data-sidebar-quota-percent]')?.className).toContain(
        'text-destructive'
      )
      expect(bar.querySelector<HTMLElement>('[data-sidebar-quota-fill]')?.style.width).toBe('0%')
      expect(bar.querySelector('[data-sidebar-quota-fill]')?.className).toContain('bg-destructive')
      expect(bar.querySelector('[data-sidebar-quota-track]')?.className).toContain(
        'bg-destructive/15'
      )
      expect(bar.querySelector('[data-sidebar-quota-fill]')?.className).not.toContain(
        'bg-status-warning'
      )
    }
  })

  it('shows only the available window for single-window accounts and omits bars when there is no quota data', () => {
    mockState.current = rosterStateWith(codexReading(30, null))
    const sessionOnly = renderSwitcher()
    expect(
      Array.from(sessionOnly.trigger.querySelectorAll('[data-sidebar-quota-bar]')).map((bar) =>
        bar.getAttribute('data-sidebar-quota-bar')
      )
    ).toEqual(['short'])
    expect(sessionOnly.trigger.querySelector('[data-sidebar-quota-percent]')?.textContent).toBe(
      '70%'
    )
    cleanup()

    mockState.current = rosterStateWith(codexReading(null, 40))
    const weeklyOnly = renderSwitcher()
    expect(
      Array.from(weeklyOnly.trigger.querySelectorAll('[data-sidebar-quota-bar]')).map((bar) =>
        bar.getAttribute('data-sidebar-quota-bar')
      )
    ).toEqual(['weekly'])
    expect(weeklyOnly.trigger.querySelector('[data-sidebar-quota-percent]')?.textContent).toBe(
      '60%'
    )
    cleanup()

    mockState.current = rosterStateWith(codexReading(null, null, { status: 'idle' }))
    const noData = renderSwitcher()
    expect(noData.trigger.querySelector('[data-sidebar-quota-bars]')).toBeNull()
    expect(noData.trigger.querySelector('[data-sidebar-quota-percent]')).toBeNull()
  })

  it('renders a monthly lower bar when an account only reports a monthly window', () => {
    const monthlyOnly: ProviderRateLimits = {
      provider: 'grok',
      status: 'ok',
      session: null,
      weekly: null,
      monthly: quotaWindow(80, 43_200),
      updatedAt: 1,
      error: null
    }
    mockState.current = rosterStateWith(monthlyOnly)
    const { trigger } = renderSwitcher()
    const bars = Array.from(trigger.querySelectorAll('[data-sidebar-quota-bar]'))
    expect(bars.map((bar) => bar.getAttribute('data-sidebar-quota-bar'))).toEqual(['monthly'])
    expect(bars[0]?.querySelector('[data-sidebar-quota-label]')?.textContent).toBe('Mo')
    expect(bars[0]?.querySelector('[data-sidebar-quota-percent]')?.textContent).toBe('20%')
  })

  it('uses the 周 short label in the Chinese locale for the weekly bar', async () => {
    await setRendererUiLanguage('zh')
    mockState.current = rosterState()
    const { trigger } = renderSwitcher()
    expect(
      trigger.querySelector('[data-sidebar-quota-bar="short"] [data-sidebar-quota-label]')
        ?.textContent
    ).toBe('5h')
    expect(
      trigger.querySelector('[data-sidebar-quota-bar="weekly"] [data-sidebar-quota-label]')
        ?.textContent
    ).toBe('周')
  })

  it('renders a clean single-line fallback trigger without quota bars and still opens the full menu', () => {
    const { trigger } = renderSwitcher()
    expect(trigger).not.toBeNull()
    expect(trigger.getAttribute('data-sidebar-account-fallback')).toBe('true')
    expect(trigger.textContent).toContain('Tavro')
    expect(trigger.textContent).not.toContain('account menu')
    expect(trigger.querySelector('[data-sidebar-quota-percent]')).toBeNull()
    expect(trigger.querySelector('[data-sidebar-quota-bars]')).toBeNull()
    expect(trigger.querySelector('[data-quota-ring-state]')).toBeNull()
    expect(trigger.querySelector('[data-sidebar-account-switch-indicator]')).not.toBeNull()

    fireEvent.click(trigger)
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="environment"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="updates"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="about"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="pet"]')).toBeNull()
  })
})

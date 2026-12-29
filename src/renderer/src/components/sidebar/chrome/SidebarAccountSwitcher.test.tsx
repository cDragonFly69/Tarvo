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
import {
  HOVER_CLOSE_DELAY_MS,
  HOVER_OPEN_DELAY_MS,
  SidebarAccountSwitcher
} from './SidebarAccountSwitcher'
import { PIN_QUOTA_SUMMARY_STORAGE_KEY } from './sidebar-quota-pin-storage'

function baseState(): Record<string, unknown> {
  return {
    open: false,
    now: 1_700_000_000_000,
    controller: null,
    providers: [],
    hasAccounts: false,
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
    hasAccounts: true,
    providers: [reading],
    activeProvider: 'codex',
    accountsByProvider: { codex: [currentAccount] },
    currentAccount
  }
}

beforeEach(() => {
  Object.assign(window, { api: { preflight: {} } })
  window.localStorage.removeItem(PIN_QUOTA_SUMMARY_STORAGE_KEY)
  mockState.current = baseState()
})

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  window.localStorage.removeItem(PIN_QUOTA_SUMMARY_STORAGE_KEY)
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
    await waitFor(() =>
      expect(document.querySelector('[data-account-menu-hint="about"]')?.textContent).toBe(
        'v1.4.217'
      )
    )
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

describe('SidebarAccountSwitcher quota ring', () => {
  it('summarizes both windows and opens the full account switcher from the personal row', () => {
    mockState.current = rosterStateWith(
      codexReading(24, 57, {
        session: { ...quotaWindow(24, 300), resetsAt: 1_700_001_000_000 },
        weekly: { ...quotaWindow(57, 10080), resetsAt: 1_700_400_000_000 }
      })
    )
    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-sidebar-status-row] [data-sidebar-account-switcher]'
    )!
    expect(trigger.title).toContain('Codex · 林舟 (lin@example.com)')
    expect(trigger.title).toMatch(/76% · Resets.+\n.+43% · Resets/)
    expect(trigger.getAttribute('aria-label')).toBe('Codex · 43%')
    const ring = trigger.querySelector('[data-sidebar-quota-ring]')!
    expect(ring.getAttribute('width')).toBe('24')
    expect(ring.getAttribute('height')).toBe('24')
    expect(ring.getAttribute('viewBox')).toBe('0 0 24 24')
    const iconWrapper = trigger.querySelector('[data-sidebar-quota-ring-icon]')!
    expect(iconWrapper.className).toContain('absolute')
    expect(iconWrapper.className).toContain('inset-0')
    expect(iconWrapper.className).toContain('flex')
    expect(iconWrapper.className).toContain('items-center')
    expect(iconWrapper.className).toContain('justify-center')
    const iconEl = iconWrapper.firstElementChild!
    expect(iconEl.getAttribute('width')).toBe('14')
    expect(iconEl.getAttribute('height')).toBe('14')
    expect(iconEl.getAttribute('class')).toContain('block')
    expect(iconEl.getAttribute('class')).toContain('shrink-0')
    expect(
      ring.querySelector('circle[stroke-linecap="round"]')?.getAttribute('stroke-dashoffset')
    ).toBe('57')
    fireEvent.click(trigger)
    const panel = document.querySelector('[data-sidebar-account-switch-view]')!
    expect(panel.querySelector('[data-sidebar-account-card="codex-primary"]')).not.toBeNull()
    expect(panel.querySelectorAll('[data-account-quota-label]')).toHaveLength(2)
    fireEvent.click(panel.querySelector('[aria-label="Add account"]')!)
    expect(panel.querySelector('[data-add-account-provider="codex"]')).not.toBeNull()
  })

  it.each([
    [49, 1, false, '#10B981'],
    [50, 1, true, '#F59E0B'],
    [80, 1, true, '#F59E0B'],
    [10, 65, false, '#F59E0B'],
    [81, null, false, '#EF4444'],
    [null, 86, true, '#EF4444'],
    [100, 0, true, '#EF4444'],
    [100, 0, false, '#10B981']
  ] as const)(
    'colors the active-state window (5h active / 7d idle) for usage %s / %s (active=%s)',
    (session, weekly, active, color) => {
      mockState.current = {
        ...rosterStateWith(codexReading(session, weekly)),
        activeProviders: active ? new Set(['codex']) : new Set()
      }
      const { trigger } = renderSwitcher()
      expect(trigger.style.color).toBe(color)
    }
  )

  it('keeps the provider accessible without inventing a quota reading', () => {
    mockState.current = rosterStateWith(codexReading(null, null, { status: 'idle' }))
    const { trigger } = renderSwitcher()
    expect(trigger.querySelector('[data-sidebar-quota-ring]')).toBeNull()
    expect(trigger.title).toContain('lin@example.com')
  })

  it('leaves settings available without an empty ring when no account exists', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-account-switcher]')).toBeNull()
    expect(container.querySelector('[data-sidebar-tavro-account-button]')).not.toBeNull()
    expect(container.querySelector('[data-sidebar-settings-button]')).not.toBeNull()
  })
})

describe('SidebarAccountSwitcher three-tier progressive interaction', () => {
  it('opens the L1 summary card after 180ms hover, keeps it open on hover-bridge, and closes 220ms after leaving', () => {
    vi.useFakeTimers()
    mockState.current = rosterStateWith(
      codexReading(61, 38, {
        session: { ...quotaWindow(61, 300), resetsAt: 1_700_001_000_000 },
        weekly: { ...quotaWindow(38, 10080), resetsAt: 1_700_400_000_000 }
      })
    )
    const { trigger } = renderSwitcher()

    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS - 20)
    })
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(20)
    })
    const popover = document.querySelector<HTMLElement>('[data-sidebar-quota-popover]')!
    expect(popover).not.toBeNull()
    expect(popover.getAttribute('data-sidebar-quota-popover-mode')).toBe('summary')
    expect(document.querySelectorAll('[data-sidebar-quota-popover]')).toHaveLength(1)
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).not.toBeNull()
    expect(document.querySelector('[data-sidebar-account-switch-view]')).toBeNull()
    expect(document.querySelector('[data-sidebar-account-name]')?.textContent).toBe(
      'lin@example.com'
    )
    expect(document.querySelectorAll('[data-sidebar-quota-bar]')).toHaveLength(2)

    // Leave ring and enter summary card within the 220ms hover-bridge window -> stays open.
    fireEvent.mouseLeave(trigger)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    fireEvent.mouseEnter(popover)
    act(() => {
      vi.advanceTimersByTime(HOVER_CLOSE_DELAY_MS + 50)
    })
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).not.toBeNull()

    // Leave summary card -> closes after 220ms.
    fireEvent.mouseLeave(popover)
    act(() => {
      vi.advanceTimersByTime(HOVER_CLOSE_DELAY_MS - 20)
    })
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(20)
    })
    expect(document.querySelector('[data-sidebar-quota-popover]')).toBeNull()
  })

  it('transitions in-place from L1 summary card to L2 full switcher without dual popovers', () => {
    vi.useFakeTimers()
    mockState.current = rosterStateWith(codexReading(24, 57))
    const { trigger } = renderSwitcher()

    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS)
    })
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).not.toBeNull()

    const switchBtn = document.querySelector<HTMLButtonElement>(
      '[data-sidebar-quota-summary-switch]'
    )!
    expect(switchBtn.textContent).toContain('(1)')
    fireEvent.click(switchBtn)

    expect(document.querySelectorAll('[data-sidebar-quota-popover]')).toHaveLength(1)
    expect(
      document
        .querySelector('[data-sidebar-quota-popover]')
        ?.getAttribute('data-sidebar-quota-popover-mode')
    ).toBe('switcher')
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).toBeNull()
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
  })

  it('opens L2 directly on ring click from closed or summary state and closes on Escape or re-click', () => {
    vi.useFakeTimers()
    mockState.current = rosterStateWith(codexReading(24, 57))
    const { trigger } = renderSwitcher()

    // Click from closed -> L2 switcher opens.
    fireEvent.click(trigger)
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()

    // Escape closes L2.
    fireEvent.keyDown(document.querySelector('[data-sidebar-quota-popover]')!, { key: 'Escape' })
    expect(document.querySelector('[data-sidebar-quota-popover]')).toBeNull()

    // Hover to L1, then click ring -> upgrades directly to L2 (does not close).
    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS)
    })
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).not.toBeNull()
    fireEvent.click(trigger)
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
    expect(document.querySelector('[data-sidebar-quota-summary-card]')).toBeNull()

    // Clicking ring again while L2 is open closes it.
    fireEvent.click(trigger)
    expect(document.querySelector('[data-sidebar-quota-popover]')).toBeNull()
  })

  it('pins L1 inline above the Seraph row, suppresses hover popover while pinned, and unpins cleanly', () => {
    vi.useFakeTimers()
    mockState.current = rosterStateWith(codexReading(24, 57))
    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')!

    // Open L1 via hover and click pin.
    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS)
    })
    const pinButton = document.querySelector<HTMLButtonElement>('[data-sidebar-quota-pin-button]')!
    expect(pinButton.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(pinButton)

    // Floating popover closes; inline pinned card renders in slot above settings row.
    expect(document.querySelector('[data-sidebar-quota-popover]')).toBeNull()
    const pinnedSlot = container.querySelector('[data-sidebar-pinned-quota-slot]')!
    const pinnedCard = pinnedSlot.querySelector('[data-sidebar-quota-summary-card]')!
    expect(pinnedCard).not.toBeNull()
    expect(pinnedCard.getAttribute('data-sidebar-quota-summary-variant')).toBe('pinned')
    expect(window.localStorage.getItem(PIN_QUOTA_SUMMARY_STORAGE_KEY)).toBe('1')

    // Hovering ring while pinned does NOT open duplicate floating L1 popover.
    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS + 100)
    })
    expect(document.querySelector('[data-sidebar-quota-popover]')).toBeNull()

    // Clicking Switch Account inside pinned card still opens L2 full switcher.
    fireEvent.click(pinnedCard.querySelector('[data-sidebar-quota-summary-switch]')!)
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
    fireEvent.click(trigger)
    expect(document.querySelector('[data-sidebar-quota-popover]')).toBeNull()

    // Clicking pin button again unpins and collapses the inline card.
    const unpinButton = pinnedCard.querySelector<HTMLButtonElement>(
      '[data-sidebar-quota-pin-button]'
    )!
    expect(unpinButton.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(unpinButton)
    expect(pinnedSlot.querySelector('[data-sidebar-quota-summary-card]')).toBeNull()
    expect(window.localStorage.getItem(PIN_QUOTA_SUMMARY_STORAGE_KEY)).toBeNull()
  })

  it('renders multi-bucket windows such as Antigravity pools inside the L1 summary card', () => {
    vi.useFakeTimers()
    const antigravityReading: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      buckets: [
        {
          name: 'Gemini 3 Pro 5h',
          usedPercent: 20,
          windowMinutes: 300,
          resetsAt: 1_700_003_600_000,
          resetDescription: null
        },
        {
          name: 'Claude / GPT 5h',
          usedPercent: 45,
          windowMinutes: 300,
          resetsAt: 1_700_007_200_000,
          resetDescription: null
        }
      ],
      updatedAt: 1,
      error: null
    }
    const account = {
      id: 'agy-1',
      label: 'dev@example.com',
      isActive: true,
      canSwitch: true,
      rateLimits: antigravityReading
    }
    mockState.current = {
      ...baseState(),
      hasAccounts: true,
      providers: [antigravityReading],
      activeProvider: 'antigravity',
      accountsByProvider: { antigravity: [account] },
      currentAccount: account
    }

    const { trigger } = renderSwitcher()
    fireEvent.mouseEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS)
    })
    const card = document.querySelector('[data-sidebar-quota-summary-card]')!
    expect(card).not.toBeNull()
    expect(card.textContent).toContain('Claude / GPT')
    expect(card.textContent).toContain('55%')
    expect(card.textContent).toContain('80%')
  })

  it('displays all logged-in providers simultaneously in L1 summary card (hover and pinned) with independent rings', () => {
    vi.useFakeTimers()
    const codex = codexReading(82, 40)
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
          resetsAt: 1_700_003_600_000,
          resetDescription: null
        }
      ],
      updatedAt: 1,
      error: null
    }
    const claude: ProviderRateLimits = {
      provider: 'claude',
      status: 'ok',
      session: quotaWindow(35, 300),
      weekly: quotaWindow(50, 10_080),
      updatedAt: 1,
      error: null
    }
    const codexAcct = {
      id: 'codex-1',
      label: 'codex@example.com',
      isActive: true,
      canSwitch: true,
      rateLimits: codex
    }
    const agyAcct = {
      id: 'agy-1',
      label: 'agy@example.com',
      isActive: true,
      canSwitch: true,
      rateLimits: antigravity
    }
    const claudeAcct = {
      id: 'claude-1',
      label: 'claude@example.com',
      isActive: true,
      canSwitch: true,
      rateLimits: claude
    }
    mockState.current = {
      ...baseState(),
      hasAccounts: true,
      providers: [codex, antigravity, claude],
      activeProvider: 'codex',
      accountsByProvider: {
        codex: [codexAcct],
        antigravity: [agyAcct],
        claude: [claudeAcct]
      },
      currentAccount: codexAcct
    }

    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')!
    const rings = container.querySelectorAll<HTMLButtonElement>('[data-sidebar-account-switcher]')
    expect(rings).toHaveLength(3)
    expect(trigger.parentElement?.textContent).not.toMatch(/\+\d/)
    expect(trigger.parentElement?.className).not.toMatch(/border|bg-/)
    for (const ring of rings) {
      expect(ring.className).toContain('size-6')
      const ringSvg = ring.querySelector('[data-sidebar-quota-ring]')
      expect(ringSvg?.getAttribute('stroke-width')).toBe('1.8')
      expect(ringSvg?.getAttribute('class')).toContain('inset-0')
      expect(ringSvg?.getAttribute('class')).toContain('block')
    }
    const claudeRing = container.querySelector<HTMLButtonElement>(
      '[data-sidebar-account-switcher="claude"]'
    )!
    fireEvent.mouseEnter(claudeRing)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS)
    })

    const card = document.querySelector('[data-sidebar-quota-summary-card]')!
    expect(card.querySelector('[data-sidebar-quota-provider="codex"]')?.textContent).toContain(
      'codex@example.com'
    )
    expect(
      card.querySelector('[data-sidebar-quota-provider="antigravity"]')?.textContent
    ).toContain('agy@example.com')
    expect(card.querySelector('[data-sidebar-quota-provider="claude"]')?.textContent).toContain(
      'claude@example.com'
    )
    expect(card.querySelector('[data-sidebar-quota-summary-switch]')?.textContent).toContain('(3)')

    expect(
      card
        .querySelector('[data-sidebar-quota-provider]')
        ?.getAttribute('data-sidebar-quota-provider')
    ).toBe('claude')
    expect(
      card.querySelector('[data-sidebar-quota-provider="claude"]')?.hasAttribute('data-focused')
    ).toBe(true)
    // Pinning also keeps all providers visible inline.
    fireEvent.click(card.querySelector<HTMLButtonElement>('[data-sidebar-quota-pin-button]')!)
    const pinnedCard = container.querySelector(
      '[data-sidebar-pinned-quota-slot] [data-sidebar-quota-summary-card]'
    )!
    expect(pinnedCard.querySelector('[data-sidebar-quota-provider="codex"]')).not.toBeNull()
    expect(pinnedCard.querySelector('[data-sidebar-quota-provider="antigravity"]')).not.toBeNull()
    expect(pinnedCard.querySelector('[data-sidebar-quota-provider="claude"]')).not.toBeNull()
    fireEvent.click(claudeRing)
    const group = document.querySelector('[data-account-provider]')!
    expect(group.getAttribute('data-account-provider')).toBe('claude')
    expect(group.getAttribute('aria-expanded')).toBe('true')
    expect(group.hasAttribute('data-focused')).toBe(true)
  })

  it('clears pending hover timers on unmount', () => {
    vi.useFakeTimers()
    mockState.current = rosterStateWith(codexReading(10, 20))
    const { trigger, unmount } = renderSwitcher()
    const before = vi.getTimerCount()
    fireEvent.mouseEnter(trigger)
    expect(vi.getTimerCount()).toBeGreaterThan(before)
    unmount()
    expect(vi.getTimerCount()).toBeLessThanOrEqual(before)
  })

  it('leaves the top status row empty when neither quota rings nor updates exist', () => {
    mockState.current = {
      ...rosterStateWith(codexReading(10, 20)),
      hasAccounts: false,
      providers: [],
      unmeteredAgent: null
    }
    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    const statusRow = container.querySelector<HTMLElement>('[data-sidebar-status-row]')
    expect(statusRow).not.toBeNull()
    expect(statusRow?.children.length).toBe(0)
    expect(statusRow?.className).toContain('empty:hidden')
  })

  it('caps overflowing quota rings into a +N pill on narrow widths without wrapping', () => {
    const originalRO = globalThis.ResizeObserver
    let resizeCb: ResizeObserverCallback | null = null
    class MockRO {
      constructor(cb: ResizeObserverCallback) {
        resizeCb = cb
      }
      observe(target: Element) {
        Object.defineProperty(target, 'getBoundingClientRect', {
          configurable: true,
          value: () => ({ width: 90, height: 24, top: 0, left: 0, right: 90, bottom: 24 })
        })
        resizeCb?.([], this as unknown as ResizeObserver)
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockRO)

    try {
      const codex = codexReading(20, 40)
      const antigravity = { ...codexReading(30, 50), provider: 'antigravity' as const }
      const claude = { ...codexReading(40, 60), provider: 'claude' as const }
      const grok = { ...codexReading(15, 25), provider: 'grok' as const }
      mockState.current = {
        ...rosterStateWith(codex),
        providers: [codex, antigravity, claude, grok],
        accountsByProvider: {
          codex: [
            { id: 'codex-primary', label: 'codex@example.com', isActive: true, rateLimits: codex }
          ],
          antigravity: [
            { id: 'agy-primary', label: 'agy@example.com', isActive: true, rateLimits: antigravity }
          ],
          claude: [
            {
              id: 'claude-primary',
              label: 'claude@example.com',
              isActive: true,
              rateLimits: claude
            }
          ],
          grok: [
            { id: 'grok-primary', label: 'grok@example.com', isActive: true, rateLimits: grok }
          ]
        }
      }

      const { container } = render(
        <TooltipProvider>
          <SidebarToolbar />
        </TooltipProvider>
      )
      const ringsContainer = container.querySelector('.sidebar-quota-rings')!
      expect(ringsContainer.className).toContain('flex-nowrap')
      const overflowBtn = container.querySelector<HTMLButtonElement>(
        '[data-sidebar-quota-overflow]'
      )
      expect(overflowBtn).not.toBeNull()
      expect(overflowBtn?.textContent).toBe('+2')
      expect(container.querySelectorAll('[data-sidebar-account-switcher]')).toHaveLength(2)

      fireEvent.click(overflowBtn!)
      expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
    } finally {
      vi.stubGlobal('ResizeObserver', originalRO)
    }
  })
})

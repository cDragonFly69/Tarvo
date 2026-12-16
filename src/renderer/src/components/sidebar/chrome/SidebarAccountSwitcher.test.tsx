// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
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
  useSidebarAccountSwitcher: (_open: boolean, setOpen: (open: boolean) => void) => ({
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
    hasAntigravity: false,
    activeProvider: 'codex',
    activeProviderRateLimits: fallbackReading,
    providerAccounts: [],
    currentAccount: {
      id: 'tavro',
      label: 'Tavro',
      isActive: true,
      canSwitch: false,
      rateLimits: fallbackReading
    },
    activeRingPair: { outerUsedPercent: null, innerUsedPercent: null, hasReading: false },
    activeRingFailed: false,
    remainingPercent: null,
    isRefreshing: false,
    isSwitching: false,
    setSelectedProvider: vi.fn(),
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
    activeProviderRateLimits: reading,
    providerAccounts: [currentAccount],
    currentAccount,
    activeRingPair: { outerUsedPercent: 24, innerUsedPercent: 57, hasReading: true },
    activeRingFailed: false,
    remainingPercent: 76
  }
}

beforeEach(() => {
  Object.assign(window, { api: { preflight: {} } })
  mockState.current = baseState()
})

afterEach(() => {
  cleanup()
  mockState.current = null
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
    const center = document.querySelector('[data-agent-cli-update-center]')!
    expect(center.querySelector('button[disabled] .animate-spin')).not.toBeNull()
    expect(document.querySelector('[data-sidebar-settings-menu]')).toBeNull()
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
    expect(document.querySelector('[data-agent-cli-update-center]')?.textContent).toContain(
      'Claude Code'
    )
    expect(document.querySelector('[data-agent-cli-update-center]')?.textContent).toContain('2.0.0')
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

describe('SidebarAccountSwitcher minimal account row', () => {
  it('renders the roster row with avatar, name, quota ring, percent and switch indicator without the email line', () => {
    mockState.current = rosterState()
    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')
    expect(trigger).not.toBeNull()
    expect(trigger?.getAttribute('data-sidebar-account-fallback')).toBeNull()
    expect(trigger?.getAttribute('title')).toBe('林舟 (lin@example.com)')
    expect(trigger?.className).toContain('h-9')
    expect(trigger?.textContent).toContain('林舟')
    expect(trigger?.textContent).not.toContain('lin@example.com')
    expect(trigger?.querySelector('[data-sidebar-quota-percent]')?.textContent).toBe('76%')
    expect(trigger?.querySelector('[data-quota-ring-state]')).not.toBeNull()
    expect(trigger?.querySelector('[data-sidebar-account-switch-indicator]')).not.toBeNull()

    fireEvent.click(trigger!)
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="pet"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="environment"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="updates"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="about"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')).toBeNull()
  })

  it('renders a clean single-line fallback trigger without quota ring and still opens the full menu', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')
    expect(trigger).not.toBeNull()
    expect(trigger?.getAttribute('data-sidebar-account-fallback')).toBe('true')
    expect(trigger?.textContent).toContain('Tavro')
    expect(trigger?.textContent).not.toContain('账号菜单')
    expect(trigger?.querySelector('[data-sidebar-quota-percent]')).toBeNull()
    expect(trigger?.querySelector('[data-quota-ring-state]')).toBeNull()
    expect(trigger?.querySelector('[data-sidebar-account-switch-indicator]')).not.toBeNull()

    fireEvent.click(trigger!)
    expect(document.querySelector('[data-sidebar-account-switch-view]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="environment"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="updates"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="about"]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="pet"]')).toBeNull()
  })
})

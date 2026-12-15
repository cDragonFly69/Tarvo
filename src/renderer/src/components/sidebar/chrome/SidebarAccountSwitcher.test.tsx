// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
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
    expect(document.querySelector('[data-sidebar-account-menu]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="pet"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="environment"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="updates"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="about"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')).not.toBeNull()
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
    expect(document.querySelector('[data-sidebar-account-menu]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="environment"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="updates"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="about"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="pet"]')).not.toBeNull()
  })
})

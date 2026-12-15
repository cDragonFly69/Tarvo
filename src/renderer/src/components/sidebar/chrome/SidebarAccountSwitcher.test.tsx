// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const fallbackReading: ProviderRateLimits = {
  provider: 'codex',
  status: 'idle',
  session: null,
  weekly: null,
  updatedAt: 0,
  error: null
}

vi.mock('./use-sidebar-account-switcher', () => ({
  useSidebarAccountSwitcher: (open: boolean, setOpen: (open: boolean) => void) => ({
    open,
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
    handleOpenChange: setOpen,
    handleSwitchAccount: vi.fn(),
    handleRefresh: vi.fn()
  })
}))

import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'

beforeEach(() => {
  Object.assign(window, { api: { preflight: {} } })
})

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('SidebarAccountSwitcher empty roster fallback', () => {
  it('renders a clean generic trigger without quota ring and still opens the Codex-like menu', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )
    const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')
    expect(trigger).not.toBeNull()
    expect(trigger?.getAttribute('data-sidebar-account-fallback')).toBe('true')
    expect(trigger?.textContent).toContain('Tavro')
    expect(trigger?.textContent).toContain('账号菜单')
    expect(trigger?.querySelector('[data-sidebar-quota-percent]')).toBeNull()
    // No ProviderQuotaRing svg in the fallback trigger.
    expect(trigger?.querySelector('[data-quota-ring-state]')).toBeNull()

    fireEvent.click(trigger!)
    expect(document.querySelector('[data-sidebar-account-menu]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="environment"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="updates"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="about"]')).not.toBeNull()
    expect(document.querySelector('[data-account-menu-item="pet"]')).not.toBeNull()
  })
})

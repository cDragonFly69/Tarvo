// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { ProviderQuotaRing } from '@/components/status-bar/usage/ProviderQuotaRing'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const mockState = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }))

vi.mock('./use-sidebar-account-switcher', () => ({
  useSidebarAccountSwitcher: (setOpen: (open: boolean) => void) => ({
    ...mockState.current,
    handleOpenChange: setOpen
  })
}))

import {
  SIDEBAR_QUOTA_RING_ICON_SIZE,
  SIDEBAR_QUOTA_RING_SIZE,
  SidebarAccountSwitcher
} from './SidebarAccountSwitcher'

const ALL_QUOTA_PROVIDERS: readonly ProviderRateLimits['provider'][] = [
  'antigravity',
  'codex',
  'grok',
  'claude',
  'minimax',
  'opencode-go',
  'kimi',
  'cursor',
  'zcode',
  'muse'
]

function makeReading(provider: ProviderRateLimits['provider']): ProviderRateLimits {
  return {
    provider,
    status: 'ok',
    session: { usedPercent: 28, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: 45, windowMinutes: 10080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null
  }
}

beforeEach(() => {
  Object.assign(window, { api: { preflight: {} } })
})

afterEach(() => {
  cleanup()
  mockState.current = null
})

describe('status bar account quota ring geometry and provider icons', () => {
  it('renders every quota provider with exact even ring center and centered 14px icon', () => {
    const providers = ALL_QUOTA_PROVIDERS.map(makeReading)
    const accountsByProvider = Object.fromEntries(
      providers.map((reading) => [
        reading.provider,
        [
          {
            id: `${reading.provider}-primary`,
            label: `${reading.provider}@example.com`,
            isActive: true,
            canSwitch: true,
            rateLimits: reading
          }
        ]
      ])
    )
    mockState.current = {
      open: false,
      now: 1_700_000_000_000,
      controller: null,
      hasAccounts: true,
      providers,
      activeProvider: 'antigravity',
      accountsByProvider,
      currentAccount: accountsByProvider.antigravity[0],
      isRefreshing: false,
      isSwitching: false,
      handleOpenChange: vi.fn(),
      handleSwitchAccount: vi.fn(),
      handleRefresh: vi.fn()
    }

    const { container } = render(
      <TooltipProvider>
        <SidebarAccountSwitcher />
      </TooltipProvider>
    )

    const buttons = container.querySelectorAll<HTMLButtonElement>('[data-sidebar-account-switcher]')
    expect(buttons).toHaveLength(ALL_QUOTA_PROVIDERS.length)

    for (const button of buttons) {
      expect(button.className).toContain('size-6')
      expect(button.className).toContain('inline-flex')
      expect(button.className).toContain('items-center')
      expect(button.className).toContain('justify-center')

      const ringSvg = button.querySelector<SVGSVGElement>('[data-sidebar-quota-ring]')!
      expect(ringSvg).not.toBeNull()
      expect(ringSvg.getAttribute('width')).toBe(String(SIDEBAR_QUOTA_RING_SIZE))
      expect(ringSvg.getAttribute('height')).toBe(String(SIDEBAR_QUOTA_RING_SIZE))
      expect(ringSvg.getAttribute('viewBox')).toBe(
        `0 0 ${SIDEBAR_QUOTA_RING_SIZE} ${SIDEBAR_QUOTA_RING_SIZE}`
      )
      expect(ringSvg.getAttribute('class')).toContain('absolute')
      expect(ringSvg.getAttribute('class')).toContain('inset-0')
      expect(ringSvg.getAttribute('class')).toContain('block')

      const circles = ringSvg.querySelectorAll('circle')
      expect(circles).toHaveLength(2)
      for (const circle of circles) {
        expect(circle.getAttribute('cx')).toBe(String(SIDEBAR_QUOTA_RING_SIZE / 2))
        expect(circle.getAttribute('cy')).toBe(String(SIDEBAR_QUOTA_RING_SIZE / 2))
      }

      const iconWrapper = button.querySelector<HTMLElement>('[data-sidebar-quota-ring-icon]')!
      expect(iconWrapper).not.toBeNull()
      expect(iconWrapper.className).toContain('absolute')
      expect(iconWrapper.className).toContain('inset-0')
      expect(iconWrapper.className).toContain('flex')
      expect(iconWrapper.className).toContain('items-center')
      expect(iconWrapper.className).toContain('justify-center')

      const iconEl = iconWrapper.firstElementChild!
      expect(iconEl).not.toBeNull()
      expect(iconEl.getAttribute('width')).toBe(String(SIDEBAR_QUOTA_RING_ICON_SIZE))
      expect(iconEl.getAttribute('height')).toBe(String(SIDEBAR_QUOTA_RING_ICON_SIZE))
      expect(iconEl.getAttribute('class')).toContain('block')
      expect(iconEl.getAttribute('class')).toContain('shrink-0')
    }
  })

  it('renders Grok with vertically centered viewBox, OpenCode Go as square, and DeepSeek as block icon', () => {
    const { container } = render(
      <div>
        <span data-testid="grok">
          <ProviderIcon provider="grok" size={14} />
        </span>
        <span data-testid="opencode-go">
          <ProviderIcon provider="opencode-go" size={14} />
        </span>
        <span data-testid="deepseek">
          <ProviderIcon provider="deepseek" size={14} />
        </span>
      </div>
    )

    const grokSvg = container.querySelector('[data-testid="grok"] svg')!
    expect(grokSvg.getAttribute('viewBox')).toBe('-70 -88 1164 1164')
    expect(grokSvg.getAttribute('width')).toBe('14')
    expect(grokSvg.getAttribute('height')).toBe('14')

    const opencodeSvg = container.querySelector('[data-testid="opencode-go"] svg')!
    expect(opencodeSvg.getAttribute('viewBox')).toBe('-30 0 300 300')
    expect(opencodeSvg.getAttribute('width')).toBe('14')
    expect(opencodeSvg.getAttribute('height')).toBe('14')

    const deepseekImg = container.querySelector('[data-testid="deepseek"] img')!
    expect(deepseekImg.getAttribute('width')).toBe('14')
    expect(deepseekImg.getAttribute('height')).toBe('14')
    expect(deepseekImg.getAttribute('class')).toContain('block')
    expect(deepseekImg.getAttribute('class')).toContain('shrink-0')
  })

  it('keeps ProviderQuotaRing outer SVG and inner icon even-sized and centered', () => {
    const { container } = render(
      <ProviderQuotaRing
        provider="antigravity"
        outerUsedPercent={20}
        innerUsedPercent={30}
        hasReading
        size={36}
      />
    )
    const outerSvg = container.querySelector('svg')!
    expect(outerSvg.getAttribute('width')).toBe('36')
    expect(outerSvg.getAttribute('height')).toBe('36')
    expect(outerSvg.getAttribute('class')).toContain('block')
    expect(outerSvg.getAttribute('class')).toContain('shrink-0')

    const iconImg = container.querySelector('img')!
    expect(iconImg.getAttribute('width')).toBe('16')
    expect(iconImg.getAttribute('height')).toBe('16')
    expect(iconImg.getAttribute('class')).toContain('block')
    expect(iconImg.getAttribute('class')).toContain('shrink-0')
  })
})

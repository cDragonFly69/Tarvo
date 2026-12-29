// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  collectActiveQuotaProviders,
  EMPTY_ACTIVE_QUOTA_PROVIDERS,
  useActiveQuotaProviders
} from '@/components/status-bar/usage/active-quota-providers'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { selectDynamicProviderQuotaRingPair } from '@/components/status-bar/usage/ProviderQuotaRing'
import { selectSidebarQuotaBars, selectSidebarQuotaRingBar } from './sidebar-account-weekly-quota'

const mockState = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }))

vi.mock('./use-sidebar-account-switcher', () => ({
  useSidebarAccountSwitcher: (setOpen: (open: boolean) => void) => {
    const activeProviders = useActiveQuotaProviders(NOW)
    return {
      ...mockState.current,
      activeProviders,
      handleOpenChange: setOpen
    }
  }
}))

import { HOVER_OPEN_DELAY_MS, SidebarAccountSwitcher } from './SidebarAccountSwitcher'

const NOW = 1_700_000_000_000

function quotaWindow(usedPercent: number, windowMinutes: number): RateLimitWindow {
  return {
    usedPercent,
    windowMinutes,
    resetsAt: NOW + 3_600_000,
    resetDescription: null
  }
}

function makeReading(
  provider: ProviderRateLimits['provider'],
  sessionUsed: number | null,
  weeklyUsed: number | null,
  overrides: Partial<ProviderRateLimits> = {}
): ProviderRateLimits {
  return {
    provider,
    status: 'ok',
    session: sessionUsed === null ? null : quotaWindow(sessionUsed, 300),
    weekly: weeklyUsed === null ? null : quotaWindow(weeklyUsed, 10_080),
    updatedAt: NOW,
    error: null,
    ...overrides
  }
}

function makeStatusEntry(overrides: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    paneKey: 'tab-1:leaf-1',
    state: 'working',
    prompt: 'test',
    updatedAt: NOW,
    stateStartedAt: NOW,
    stateHistory: [],
    agentType: 'claude',
    ...overrides
  }
}

beforeEach(() => {
  Object.assign(window, { api: { preflight: {} } })
})

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  mockState.current = null
  await setRendererUiLanguage('en')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('collectActiveQuotaProviders', () => {
  it('marks only fresh working providers active and ignores done, waiting, stale, or unconfirmed rows', () => {
    const statuses = new Map<string, AgentStatusEntry>([
      [
        'pane-claude-working',
        makeStatusEntry({
          paneKey: 'pane-claude-working',
          agentType: 'claude',
          state: 'working',
          updatedAt: NOW
        })
      ],
      [
        'pane-codex-done',
        makeStatusEntry({
          paneKey: 'pane-codex-done',
          agentType: 'codex',
          state: 'done',
          updatedAt: NOW
        })
      ],
      [
        'pane-grok-waiting',
        makeStatusEntry({
          paneKey: 'pane-grok-waiting',
          agentType: 'grok',
          state: 'waiting',
          updatedAt: NOW
        })
      ],
      [
        'pane-agy-stale',
        makeStatusEntry({
          paneKey: 'pane-agy-stale',
          agentType: 'antigravity',
          state: 'working',
          updatedAt: NOW - 60 * 60 * 1000
        })
      ],
      [
        'pane-kimi-unconfirmed',
        makeStatusEntry({
          paneKey: 'pane-kimi-unconfirmed',
          agentType: 'kimi',
          state: 'working',
          updatedAt: NOW,
          restoredUnconfirmed: true
        })
      ]
    ])
    const active = collectActiveQuotaProviders(statuses, NOW)
    expect(active.has('claude')).toBe(true)
    expect(active.has('codex')).toBe(false)
    expect(active.has('grok')).toBe(false)
    expect(active.has('antigravity')).toBe(false)
    expect(active.has('kimi')).toBe(false)
  })

  it('recognizes working child/subagent work and returns shared empty set when idle', () => {
    const empty = collectActiveQuotaProviders(new Map(), NOW)
    expect(empty).toBe(EMPTY_ACTIVE_QUOTA_PROVIDERS)

    const statuses = new Map<string, AgentStatusEntry>([
      [
        'pane-parent-done-child-working',
        makeStatusEntry({
          paneKey: 'pane-parent-done-child-working',
          agentType: 'codex',
          state: 'done',
          structuredHostOwned: true,
          subagents: [{ id: 'sub-1', state: 'working', startedAt: NOW, agentType: 'codex' }]
        })
      ]
    ])
    const active = collectActiveQuotaProviders(statuses, NOW)
    expect(active.has('codex')).toBe(true)
  })

  it('maps claude-agent-teams to claude so active team sessions trigger 5h window', () => {
    const statuses = new Map<string, AgentStatusEntry>([
      [
        'pane-claude-teams',
        makeStatusEntry({
          paneKey: 'pane-claude-teams',
          agentType: 'claude-agent-teams',
          state: 'working',
          updatedAt: NOW
        })
      ]
    ])
    const active = collectActiveQuotaProviders(statuses, NOW)
    expect(active.has('claude')).toBe(true)
  })

  it('reuses the same Set reference across agentStatusEpoch bumps when active providers are unchanged', () => {
    useAppStore.setState({
      agentStatusByPaneKey: acceptedAgentStatuses([
        [
          'pane-claude-stable',
          makeStatusEntry({
            paneKey: 'pane-claude-stable',
            agentType: 'claude',
            state: 'working',
            updatedAt: NOW
          })
        ]
      ]),
      agentStatusEpoch: 1
    })
    const seen: ReadonlySet<ProviderRateLimits['provider']>[] = []
    function Probe() {
      seen.push(useActiveQuotaProviders(NOW))
      return null
    }
    const view = render(<Probe />)
    act(() => {
      useAppStore.setState({ agentStatusEpoch: 2 })
    })
    view.rerender(<Probe />)
    expect(seen.length).toBeGreaterThanOrEqual(2)
    expect(seen.at(-1)).toBe(seen[0])
  })
})

describe('selectSidebarQuotaRingBar and selectDynamicProviderQuotaRingPair', () => {
  it('switches between 5h (active) and 7d (idle) and gracefully falls back on single-window data', () => {
    const dual = makeReading('claude', 15, 65) // 5h remaining 85%, 7d remaining 35%
    const dualBars = selectSidebarQuotaBars(dual)
    expect(selectSidebarQuotaRingBar(dualBars, true)).toMatchObject({
      window: 'short',
      remainingPercent: 85
    })
    expect(selectSidebarQuotaRingBar(dualBars, false)).toMatchObject({
      window: 'weekly',
      remainingPercent: 35
    })

    expect(selectDynamicProviderQuotaRingPair(dual, true)).toEqual({
      outerUsedPercent: 15,
      innerUsedPercent: 65,
      hasReading: true,
      activeWindow: 'short'
    })
    expect(selectDynamicProviderQuotaRingPair(dual, false)).toEqual({
      outerUsedPercent: 65,
      innerUsedPercent: 15,
      hasReading: true,
      activeWindow: 'weekly'
    })

    // Single-window: only 5h -> idle falls back to 5h
    const only5h = makeReading('codex', 25, null)
    const only5hBars = selectSidebarQuotaBars(only5h)
    expect(selectSidebarQuotaRingBar(only5hBars, false)).toMatchObject({
      window: 'short',
      remainingPercent: 75
    })
    expect(selectDynamicProviderQuotaRingPair(only5h, false)).toEqual({
      outerUsedPercent: 25,
      innerUsedPercent: null,
      hasReading: true,
      activeWindow: 'short'
    })

    // Single-window: only 7d -> active falls back to 7d
    const only7d = makeReading('claude', null, 40)
    const only7dBars = selectSidebarQuotaBars(only7d)
    expect(selectSidebarQuotaRingBar(only7dBars, true)).toMatchObject({
      window: 'weekly',
      remainingPercent: 60
    })
    expect(selectDynamicProviderQuotaRingPair(only7d, true)).toEqual({
      outerUsedPercent: 40,
      innerUsedPercent: null,
      hasReading: true,
      activeWindow: 'weekly'
    })

    // Monthly-only provider (e.g. Grok) -> never blank or NaN
    const monthlyOnly = makeReading('grok', null, null, {
      monthly: quotaWindow(30, 43_200)
    })
    const monthlyBars = selectSidebarQuotaBars(monthlyOnly)
    expect(selectSidebarQuotaRingBar(monthlyBars, false)).toMatchObject({
      window: 'monthly',
      remainingPercent: 70
    })
    expect(selectSidebarQuotaRingBar(monthlyBars, true)).toMatchObject({
      window: 'monthly',
      remainingPercent: 70
    })

    // No reading -> null, never 0% or NaN
    const emptyReading = makeReading('codex', null, null, { status: 'idle' })
    expect(selectSidebarQuotaRingBar(selectSidebarQuotaBars(emptyReading), false)).toBeNull()
    expect(selectDynamicProviderQuotaRingPair(emptyReading, false)).toEqual({
      outerUsedPercent: null,
      innerUsedPercent: null,
      hasReading: false,
      activeWindow: null
    })
  })
})

describe('SidebarAccountSwitcher dynamic 5h / 7d switching', () => {
  it('switches an agent ring from 5h while active back to 7d when idle without affecting other idle agents', async () => {
    vi.useFakeTimers()
    await setRendererUiLanguage('zh')

    const claude = makeReading('claude', 12, 62) // 5h: 88% (green), 7d: 38% (amber)
    const codex = makeReading('codex', 20, 70) // 5h: 80% (green), 7d: 30% (amber)
    const antigravity: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      buckets: [
        { ...quotaWindow(10, 300), name: 'Gemini Models · 5h' }, // 90%
        { ...quotaWindow(55, 10_080), name: 'Gemini Models · weekly' } // 45%
      ],
      updatedAt: NOW,
      error: null
    }
    const makeAcct = (id: string, limits: ProviderRateLimits) => ({
      id,
      label: `${id}@example.com`,
      isActive: true,
      canSwitch: true,
      rateLimits: limits
    })
    const accountsByProvider = {
      claude: [makeAcct('claude-1', claude)],
      codex: [makeAcct('codex-1', codex)],
      antigravity: [makeAcct('agy-1', antigravity)]
    }

    // Phase 1: Claude active in store, Codex & Antigravity idle
    useAppStore.setState({
      agentStatusByPaneKey: acceptedAgentStatuses([
        [
          'pane-claude-1',
          makeStatusEntry({
            paneKey: 'pane-claude-1',
            agentType: 'claude',
            state: 'working',
            updatedAt: NOW
          })
        ]
      ])
    })

    mockState.current = {
      open: false,
      now: NOW,
      controller: null,
      hasAccounts: true,
      providers: [claude, codex, antigravity],
      activeProvider: 'claude',
      accountsByProvider,
      currentAccount: accountsByProvider.claude[0],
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

    const claudeBtn = container.querySelector<HTMLButtonElement>(
      '[data-sidebar-account-switcher="claude"]'
    )!
    const codexBtn = container.querySelector<HTMLButtonElement>(
      '[data-sidebar-account-switcher="codex"]'
    )!
    const agyBtn = container.querySelector<HTMLButtonElement>(
      '[data-sidebar-account-switcher="antigravity"]'
    )!

    // Claude is active -> shows 5h (88% remaining, offset 12, green)
    expect(claudeBtn.getAttribute('data-quota-window')).toBe('short')
    expect(claudeBtn.getAttribute('data-quota-provider-active')).toBe('true')
    expect(claudeBtn.getAttribute('aria-label')).toBe('Claude · 88%')
    expect(claudeBtn.style.color).toBe('#10B981')
    expect(
      claudeBtn.querySelector('circle[stroke-linecap="round"]')?.getAttribute('stroke-dashoffset')
    ).toBe('12')
    expect(claudeBtn.title).toContain('5 小时限额')
    expect(claudeBtn.title).toContain('使用中')
    expect(claudeBtn.title).toContain('88%')
    expect(claudeBtn.title).toContain('38%')

    // Codex & Antigravity are idle -> stay on 7d (30% & 45% remaining, amber)
    expect(codexBtn.getAttribute('data-quota-window')).toBe('weekly')
    expect(codexBtn.getAttribute('data-quota-provider-active')).toBeNull()
    expect(codexBtn.getAttribute('aria-label')).toBe('Codex · 30%')
    expect(codexBtn.style.color).toBe('#F59E0B')
    expect(codexBtn.title).toContain('每周限额')
    expect(codexBtn.title).toContain('空闲')

    expect(agyBtn.getAttribute('data-quota-window')).toBe('weekly')
    expect(agyBtn.getAttribute('aria-label')).toBe('Antigravity · 45%')

    // Hover L1 summary card shows active badge on Claude and idle weekly badge on Codex
    fireEvent.mouseEnter(claudeBtn)
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS)
    })
    const summaryCard = document.querySelector('[data-sidebar-quota-summary-card]')!
    expect(
      summaryCard.querySelector(
        '[data-sidebar-quota-provider="claude"] [data-sidebar-quota-ring-window]'
      )?.textContent
    ).toContain('使用中')
    expect(
      summaryCard.querySelector(
        '[data-sidebar-quota-provider="codex"] [data-sidebar-quota-ring-window]'
      )?.textContent
    ).toContain('空闲')

    // Phase 2: Claude finishes work in store -> dynamically switches back to 7d (38% remaining, offset 62, amber)
    act(() => {
      useAppStore.setState({
        agentStatusByPaneKey: acceptedAgentStatuses([
          [
            'pane-claude-1',
            makeStatusEntry({
              paneKey: 'pane-claude-1',
              agentType: 'claude',
              state: 'done',
              updatedAt: NOW + 1_000
            })
          ]
        ])
      })
    })

    const claudeBtnIdle = container.querySelector<HTMLButtonElement>(
      '[data-sidebar-account-switcher="claude"]'
    )!
    expect(claudeBtnIdle.getAttribute('data-quota-window')).toBe('weekly')
    expect(claudeBtnIdle.getAttribute('data-quota-provider-active')).toBeNull()
    expect(claudeBtnIdle.getAttribute('aria-label')).toBe('Claude · 38%')
    expect(claudeBtnIdle.style.color).toBe('#F59E0B')
    expect(
      claudeBtnIdle
        .querySelector('circle[stroke-linecap="round"]')
        ?.getAttribute('stroke-dashoffset')
    ).toBe('62')
    expect(claudeBtnIdle.title).toContain('每周限额')
    expect(claudeBtnIdle.title).toContain('空闲')
  })
})

// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NetworkEntry, NetworkSnapshot } from '../../../../../shared/network/managed-network'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../shared/security/network-monitor-types'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NetworkPanelContent } from './NetworkPanel'

const MONITOR_SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: 'FlClash',
  egress: {
    ip: '80.174.61.71',
    countryName: '西班牙',
    countryCode: 'ES',
    ipTypeLabel: '机房 IP',
    grade: 'B',
    ipStableSince: Date.now() - 60 * 60 * 1000
  },
  totals: { blocked: 0, direct: 1 },
  agents: [
    {
      agent: 'claude',
      bytesTotal: 12 * 1024 * 1024,
      blockedCount: 0,
      directCount: 0,
      healthSegments: 8
    }
  ],
  recentConnections: [
    {
      domain: 'api.anthropic.com',
      agent: 'claude',
      routeType: 'proxied',
      countryCode: 'ES',
      count: 14,
      lastSeenAt: 2,
      bytesTotal: 256 * 1024
    }
  ],
  updatedAt: 2
}

function createMonitorApi(): NetworkMonitorApi {
  return {
    getNetworkMonitorSnapshot: vi.fn().mockResolvedValue(MONITOR_SNAPSHOT),
    refreshNetworkEgress: vi.fn().mockResolvedValue(MONITOR_SNAPSHOT),
    setNetworkMonitorActive: vi.fn(),
    onNetworkMonitorUpdate: vi.fn(() => () => {})
  }
}

function createManyManagedEntries(count: number): NetworkEntry[] {
  const base = Date.parse('2026-12-25T03:00:00Z')
  return Array.from({ length: count }, (_, index) => ({
    id: `entry-${index}`,
    host: `service-${index}.example.test`,
    port: '443',
    protocol: 'CONNECT',
    source: 'claude',
    state: 'completed',
    route: 'proxy',
    proxyEndpoint: 'http://127.0.0.1:7897',
    routeEvidence: 'connection',
    startedAt: base + index * 1_000,
    endedAt: base + index * 1_000 + 400,
    bytesSent: 1_024,
    bytesReceived: 4_096
  }))
}

class ImmediateIntersectionObserver {
  private readonly callback: IntersectionObserverCallback

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
  }

  observe(target: Element): void {
    this.callback(
      [{ isIntersecting: true, target } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    )
  }

  disconnect(): void {}
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', ImmediateIntersectionObserver)
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      platform: { get: () => ({ platform: 'darwin' }) },
      settings: {}
    }
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('NetworkPanelContent layout isolation', () => {
  it('keeps expanded advanced routing inside the single scroll flow with strict clipping and no overlap against the egress card', async () => {
    const entries = createManyManagedEntries(25)
    const getConnections = vi.fn(async (): Promise<NetworkSnapshot> => ({
      scope: 'managed',
      entries,
      totalEntries: entries.length
    }))
    const monitorApi = createMonitorApi()

    const { container } = render(
      <TooltipProvider>
        <NetworkPanelContent getConnections={getConnections} monitorApi={monitorApi} />
      </TooltipProvider>
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    const section = container.querySelector('section')
    const monitorRoot = container.querySelector<HTMLElement>('[data-network-monitor-panel]')
    const egressCard = container.querySelector<HTMLElement>('[data-network-egress-card]')
    const scrollContainer = container.querySelector<HTMLElement>('[data-network-monitor-scroll]')
    const advancedRouting = container.querySelector<HTMLDetailsElement>(
      '[data-network-advanced-routing]'
    )
    const agentList = container.querySelector<HTMLElement>('[data-network-agent-list]')
    const activitySection = container.querySelector<HTMLElement>('[data-network-activity-section]')

    expect(section).not.toBeNull()
    expect(monitorRoot).not.toBeNull()
    expect(egressCard).not.toBeNull()
    expect(scrollContainer).not.toBeNull()
    expect(advancedRouting).not.toBeNull()
    expect(agentList).not.toBeNull()
    expect(activitySection).not.toBeNull()

    // Panel and monitor roots must clip overflow so inner content can never bleed across sections.
    expect(section?.className).toContain('min-h-0')
    expect(section?.className).toContain('overflow-hidden')
    expect(monitorRoot?.className).toContain('min-h-0')
    expect(monitorRoot?.className).toContain('overflow-hidden')
    expect(egressCard?.className).toContain('shrink-0')
    expect(scrollContainer?.className).toContain('min-h-0')
    expect(scrollContainer?.className).toContain('overflow-y-auto')

    // All sections share the single continuous scroll flow (no competing nested scroll boxes).
    expect(monitorRoot?.contains(egressCard!)).toBe(true)
    expect(scrollContainer?.contains(egressCard!)).toBe(true)
    expect(scrollContainer?.contains(agentList!)).toBe(true)
    expect(scrollContainer?.contains(activitySection!)).toBe(true)
    expect(scrollContainer?.contains(advancedRouting!)).toBe(true)
    // No redundant secondary header: section directly hosts NetworkMonitorPanel.
    expect(section?.children.length).toBe(1)
    expect(section?.querySelector('header h2')).toBeNull()

    // Expand advanced routing and verify all rows mount inside the scroll flow after recent connections.
    const summary = advancedRouting!.querySelector('summary')
    expect(summary).not.toBeNull()
    await act(async () => {
      fireEvent.click(summary!)
      advancedRouting!.open = true
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(advancedRouting!.open).toBe(true)
    expect(screen.getAllByText('80.174.61.71').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('service-0.example.test')).toBeTruthy()
    expect(screen.getByText('service-24.example.test')).toBeTruthy()

    const scrollChildren = Array.from(scrollContainer!.children)
    expect(scrollChildren.indexOf(egressCard!)).toBeLessThan(
      scrollChildren.indexOf(activitySection!)
    )
    expect(scrollChildren.indexOf(activitySection!)).toBeLessThan(
      scrollChildren.indexOf(advancedRouting!)
    )

    // Only agents with real traffic/connections render; never show idle placeholder text.
    const renderedAgents = Array.from(container.querySelectorAll('[data-network-agent]')).map(
      (row) => row.getAttribute('data-network-agent')
    )
    expect(renderedAgents).toEqual(['claude'])
    expect(screen.queryByText('还没有联网')).toBeNull()
    expect(screen.queryByText('Not online yet')).toBeNull()
    expect(screen.queryByText('Not connected yet')).toBeNull()
  })
})

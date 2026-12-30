import { describe, expect, it } from 'vitest'
import type { NetworkMonitorSnapshot } from '../../../../../../shared/security/network-monitor-types'
import { buildActivityListModel, deriveNetworkSidebarState } from './network-monitor-state'

const LIVE_EGRESS = {
  ip: '198.51.100.10',
  countryName: '美国',
  countryCode: 'US',
  city: 'Los Angeles',
  ipTypeLabel: '原生住宅',
  grade: 'A' as const,
  status: 'normal' as const
}

const BASE_SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: 'FlClash',
  egress: LIVE_EGRESS,
  totals: { blocked: 0, direct: 0 },
  agents: [
    {
      agent: 'tavro',
      bytesTotal: 400_000,
      blockedCount: 0,
      directCount: 0,
      healthSegments: 9,
      latencyMs: 560
    },
    {
      agent: 'claude',
      bytesTotal: 80_000,
      blockedCount: 0,
      directCount: 0,
      healthSegments: 9,
      latencyMs: 574
    },
    {
      agent: 'antigravity',
      bytesTotal: 66_000_000,
      blockedCount: 0,
      directCount: 0,
      healthSegments: 9,
      latencyMs: 420
    }
  ],
  recentConnections: [
    {
      domain: 'googleapis.com',
      agent: 'antigravity',
      routeType: 'proxied',
      countryCode: 'US',
      count: 10,
      lastSeenAt: 1000,
      bytesTotal: 1_000_000,
      latencyMs: 420
    },
    {
      domain: 'mystery.example.test',
      agent: 'other',
      routeType: 'proxied',
      countryCode: 'US',
      count: 2,
      lastSeenAt: 900,
      bytesTotal: 4_096,
      latencyMs: 310
    }
  ],
  updatedAt: 1000
}

describe('network-monitor-state', () => {
  it('separates historical blocked count from active restriction (recovered with history)', () => {
    const recovered = deriveNetworkSidebarState({
      snapshot: {
        ...BASE_SNAPSHOT,
        totals: { blocked: 64, direct: 0 },
        recentConnections: [
          {
            domain: 'api.anthropic.com',
            agent: 'claude',
            routeType: 'blocked',
            countryCode: '',
            count: 1,
            lastSeenAt: 1800,
            bytesTotal: 0,
            latencyMs: null
          }
        ]
      },
      lastKnownEgress: LIVE_EGRESS,
      initialLoading: false,
      strictProxyEnabled: true,
      strictProxyUrl: 'http://127.0.0.1:7890',
      proxyGuard: {
        blocked: false,
        reason: null,
        proxyEndpoint: 'http://127.0.0.1:7890',
        blockedAt: null,
        recoveredAt: 2000,
        blockedRequestCount: 64,
        blockedCount: 64,
        recentBlockedRequests: []
      },
      alerts: [{ kind: 'proxy-stalled', detectedAt: 1700, count: 1 }]
    })

    expect(recovered.connectivity).toBe('connected')
    expect(recovered.isClaudeBlocked).toBe(false)
    expect(recovered.restrictedApps.has('claude')).toBe(false)
    expect(recovered.hasBlockedHistory).toBe(true)
    expect(recovered.blockedCount).toBe(64)
    expect(recovered.metricsValid).toBe(true)
    expect(recovered.proxyLocked).toBe(true)
  })

  it('distinguishes partial app restriction from global proxy unavailability', () => {
    const partial = deriveNetworkSidebarState({
      snapshot: BASE_SNAPSHOT,
      lastKnownEgress: LIVE_EGRESS,
      initialLoading: false,
      strictProxyEnabled: false,
      strictProxyUrl: '',
      proxyGuard: {
        blocked: true,
        reason: 'datacenter-ip',
        proxyEndpoint: 'http://127.0.0.1:7890',
        blockedAt: 1500,
        recoveredAt: null,
        blockedRequestCount: 12,
        blockedCount: 12,
        recentBlockedRequests: []
      },
      alerts: [{ kind: 'proxy-stalled', detectedAt: 1500, count: 12 }]
    })

    expect(partial.connectivity).toBe('partial-restricted')
    expect(partial.restrictedApps.get('claude')).toBe('blocked')
    expect(partial.metricsValid).toBe(true)
    expect(partial.egressFreshness).toBe('live')
  })

  it('preserves last-known egress on disconnect and invalidates live metrics without faking IP', () => {
    const offlineWithHistory = deriveNetworkSidebarState({
      snapshot: { ...BASE_SNAPSHOT, egress: null },
      lastKnownEgress: LIVE_EGRESS,
      initialLoading: false,
      strictProxyEnabled: false,
      strictProxyUrl: '',
      proxyGuard: null,
      alerts: []
    })
    expect(offlineWithHistory.connectivity).toBe('unavailable')
    expect(offlineWithHistory.egressFreshness).toBe('last-known')
    expect(offlineWithHistory.effectiveEgress?.ip).toBe(LIVE_EGRESS.ip)
    expect(offlineWithHistory.metricsValid).toBe(false)

    const offlineNoHistory = deriveNetworkSidebarState({
      snapshot: { ...BASE_SNAPSHOT, egress: null },
      lastKnownEgress: null,
      initialLoading: false,
      strictProxyEnabled: false,
      strictProxyUrl: '',
      proxyGuard: null,
      alerts: []
    })
    expect(offlineNoHistory.connectivity).toBe('unavailable')
    expect(offlineNoHistory.egressFreshness).toBe('none')
    expect(offlineNoHistory.effectiveEgress).toBeNull()
  })

  it('folds owned domains under parent app without double counting, keeps unknown standalone, and sorts unknown latency last', () => {
    const model = buildActivityListModel({
      agents: BASE_SNAPSHOT.agents,
      connections: BASE_SNAPSHOT.recentConnections,
      restrictedApps: new Map([['claude', 'blocked']]),
      sortBy: 'latency',
      filterBy: 'all',
      metricsValid: true
    })

    // Antigravity (420ms) < Tavro (560ms) < Claude (blocked => Infinity at end).
    expect(model.groups.map((g) => g.agent.agent)).toEqual(['antigravity', 'tavro', 'claude'])
    const antigravity = model.groups[0]!
    expect(antigravity.agent.bytesTotal).toBe(66_000_000)
    expect(antigravity.children.map((c) => c.domain)).toEqual(['googleapis.com'])
    // Unknown owner (`other`) stays standalone, never guessed into an app.
    expect(model.unattributedConnections.map((c) => c.domain)).toEqual(['mystery.example.test'])
  })

  it('keeps Claude row healthy when only background telemetry domains are filtered under a healthy proxy', () => {
    const telemetrySnapshot: NetworkMonitorSnapshot = {
      ...BASE_SNAPSHOT,
      totals: { blocked: 4, direct: 0 },
      recentConnections: [
        ...BASE_SNAPSHOT.recentConnections,
        {
          domain: 'api.anthropic.com',
          agent: 'claude',
          routeType: 'proxied',
          countryCode: 'US',
          count: 8,
          lastSeenAt: 1100,
          bytesTotal: 512_000,
          latencyMs: 420
        },
        {
          domain: 'datadoghq.com',
          agent: 'claude',
          routeType: 'blocked',
          countryCode: '',
          count: 3,
          lastSeenAt: 1200,
          bytesTotal: 0,
          latencyMs: null
        },
        {
          domain: 'statsig.anthropic.com',
          agent: 'claude',
          routeType: 'blocked',
          countryCode: '',
          count: 1,
          lastSeenAt: 1250,
          bytesTotal: 0,
          latencyMs: null
        }
      ]
    }

    const derived = deriveNetworkSidebarState({
      snapshot: telemetrySnapshot,
      lastKnownEgress: LIVE_EGRESS,
      initialLoading: false,
      strictProxyEnabled: true,
      strictProxyUrl: 'http://127.0.0.1:7890',
      proxyGuard: {
        blocked: false,
        reason: null,
        proxyEndpoint: 'http://127.0.0.1:7890',
        blockedAt: null,
        recoveredAt: null,
        blockedRequestCount: 0,
        blockedCount: 0,
        recentBlockedRequests: []
      },
      alerts: []
    })

    expect(derived.connectivity).toBe('connected')
    expect(derived.isClaudeBlocked).toBe(false)
    expect(derived.restrictedApps.has('claude')).toBe(false)
  })
})

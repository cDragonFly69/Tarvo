// @vitest-environment happy-dom

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  NetworkDeepAuditOptimizeResult,
  NetworkDeepAuditReport
} from '../../../../../../shared/security/network-deep-audit-types'
import { NetworkDeepAuditCard } from './NetworkDeepAuditCard'

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'api')
})

function buildSampleReport(
  overrides: Partial<NetworkDeepAuditReport> = {}
): NetworkDeepAuditReport {
  return {
    checkedAt: 1_760_000_000_000,
    localPlatform: 'darwin',
    proxyUrl: 'http://127.0.0.1:1082',
    primaryIp: '80.174.61.71',
    primaryCountryCode: 'US',
    primaryCountryName: '美国',
    primaryAsn: 'AS6282',
    primaryOrg: 'Fiber Optical Network LLC',
    endpoints: [
      {
        id: 'observer',
        label: 'TCP/TLS 观测点',
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        latencyMs: 420
      },
      {
        id: 'ipv4',
        label: 'IPv4 回显',
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        latencyMs: 310
      },
      {
        id: 'cloudflare',
        label: 'Cloudflare 边缘',
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        colo: 'LAX',
        latencyMs: 280
      }
    ],
    endpointsConsistent: true,
    ipv6: { reachable: false, ip: null, localPublicAddresses: [], bypassDetected: false },
    proxyHeaders: {
      available: true,
      via: null,
      forwarded: null,
      xForwardedFor: null,
      otherDetected: [],
      leaked: false
    },
    tcpStack: {
      available: true,
      synOs: 'linux',
      ttl: 53,
      initialTtl: 64,
      hops: 11,
      mss: 1460,
      mtu: 1500,
      windowSize: 42340,
      windowScale: 12,
      ja4t: '42340_2-4-8-1-3_1460_12',
      p0f: null,
      osMismatch: true,
      isWindowsRelay: false,
      lowMss: false
    },
    latencyGap: {
      available: true,
      clientRttMs: 447,
      observerRttMs: 141,
      gapMs: 306,
      proxySuspected: true,
      highRelayOverhead: true
    },
    aiPlatforms: [
      {
        host: 'claude.ai',
        label: 'claude.ai',
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        colo: 'LAX',
        latencyMs: 290,
        reachable: true,
        consistentWithPrimary: true,
        restrictedRegion: false
      },
      {
        host: 'api.anthropic.com',
        label: 'api.anthropic.com',
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        colo: 'LAX',
        latencyMs: 260,
        reachable: true,
        consistentWithPrimary: true,
        restrictedRegion: false
      },
      {
        host: 'chatgpt.com',
        label: 'chatgpt.com',
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        colo: 'LAX',
        latencyMs: 270,
        reachable: true,
        consistentWithPrimary: true,
        restrictedRegion: false
      },
      {
        host: 'api.openai.com',
        label: 'api.openai.com',
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        colo: 'LAX',
        latencyMs: 250,
        reachable: true,
        consistentWithPrimary: true,
        restrictedRegion: false
      }
    ],
    quicUdp: {
      quicDisabledInApp: true,
      webrtcNonProxiedUdpDisabled: true,
      udpReachable: false,
      udpSourceIp: null,
      tcpSourceIp: '80.174.61.71',
      udpBypassLeak: false,
      http3Observed: false
    },
    items: [
      { id: 'multi-endpoint', status: 'ok', autoFixable: false, recommendedActions: [] },
      { id: 'ipv6-egress', status: 'ok', autoFixable: false, recommendedActions: [] },
      { id: 'proxy-headers', status: 'ok', autoFixable: false, recommendedActions: [] },
      {
        id: 'tcp-stack',
        status: 'warn',
        autoFixable: false,
        recommendedActions: ['l3-vpn-guidance']
      },
      {
        id: 'latency-gap',
        status: 'warn',
        autoFixable: true,
        recommendedActions: ['select-fastest-node']
      },
      { id: 'ai-platforms', status: 'ok', autoFixable: false, recommendedActions: [] },
      { id: 'quic-udp', status: 'ok', autoFixable: false, recommendedActions: [] }
    ],
    issueCount: 2,
    autoFixableCount: 1,
    proxyControllerAvailable: true,
    proxyAutoSwitchActive: false,
    currentProxyNode: 'US-01',
    ...overrides
  }
}

describe('NetworkDeepAuditCard', () => {
  it('runs deep audit on first expand, renders all 7 checks, and triggers one-click optimize', async () => {
    const initial = buildSampleReport()
    const afterOpt = buildSampleReport({
      latencyGap: {
        available: true,
        clientRttMs: 205,
        observerRttMs: 140,
        gapMs: 65,
        proxySuspected: false,
        highRelayOverhead: false
      },
      items: initial.items.map((item) =>
        item.id === 'latency-gap'
          ? { id: 'latency-gap', status: 'ok', autoFixable: false, recommendedActions: [] }
          : item
      ),
      issueCount: 1,
      autoFixableCount: 0
    })
    const optResult: NetworkDeepAuditOptimizeResult = {
      applied: [
        {
          action: 'select-fastest-node',
          ok: true,
          detail: '已优选并固定节点 US-Fast（测速 135 ms）'
        }
      ],
      skipped: [],
      manualItems: [{ action: 'l3-vpn-guidance' }],
      requiresRestartForQuic: false,
      switchedNode: { from: 'US-01', to: 'US-Fast', latencyMs: 135 },
      report: afterOpt
    }

    const runNetworkDeepAudit = vi.fn().mockResolvedValue(initial)
    const optimizeNetworkDeepAudit = vi.fn().mockResolvedValue(optResult)
    const onAfterOptimize = vi.fn()

    Reflect.set(window, 'api', {
      networkMonitor: { runNetworkDeepAudit, optimizeNetworkDeepAudit }
    })

    const { container } = render(<NetworkDeepAuditCard onAfterOptimize={onAfterOptimize} />)
    expect(runNetworkDeepAudit).not.toHaveBeenCalled()

    const toggle = container.querySelector<HTMLButtonElement>('[data-network-deep-audit-toggle]')
    fireEvent.click(toggle!)

    await waitFor(() => {
      expect(container.querySelectorAll('[data-deep-audit-item]').length).toBe(7)
    })
    expect(runNetworkDeepAudit).toHaveBeenCalledTimes(1)
    // Rows default to collapsed so the sidebar stays clean and scannable.
    expect(container.querySelectorAll('[data-deep-audit-item][open]').length).toBe(0)
    expect(container.textContent).toContain('42340_2-4-8-1-3_1460_12')
    expect(container.textContent).toContain('1460 / 1500')
    expect(container.textContent).toContain('447 ms')
    expect(container.textContent).toContain('141 ms')
    expect(container.textContent).toContain('claude.ai')
    expect(container.textContent).toContain('api.openai.com')

    const optimizeBtn = container.querySelector<HTMLButtonElement>(
      '[data-network-deep-audit-optimize]'
    )
    expect(optimizeBtn).not.toBeNull()
    fireEvent.click(optimizeBtn!)

    await waitFor(() => {
      expect(
        container.querySelector('[data-network-deep-audit-optimize-result]')?.textContent
      ).toContain('US-Fast')
    })
    expect(optimizeNetworkDeepAudit).toHaveBeenCalledTimes(1)
    expect(onAfterOptimize).toHaveBeenCalledTimes(1)
  })
})

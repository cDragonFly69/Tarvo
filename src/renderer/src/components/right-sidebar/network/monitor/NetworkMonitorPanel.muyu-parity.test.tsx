// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import { NetworkMonitorPanel } from './NetworkMonitorPanel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('NetworkMonitorPanel Muyu 2.2.0 pixel parity', () => {
  it('renders 3-segment header, IP copy/mask, details drawer, column header, oscilloscope SVG, and root-domain grouping', async () => {
    const writeClipboardText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { ui: { writeClipboardText } }
    })
    try {
      const now = Date.now()
      const muyuSnapshot: NetworkMonitorSnapshot = {
        proxyClientName: 'FlClash',
        probeLatencyMs: 550,
        downloadBytesPerSec: 131_072,
        egress: {
          ip: '80.174.61.71',
          countryName: '美国',
          countryCode: 'US',
          city: 'Los Angeles',
          region: 'California',
          registeredCountryCode: 'ES',
          registeredCountryName: '西班牙',
          isBroadcastIp: true,
          org: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
          carrierName: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
          carrierDomain: 'airenetworks.es',
          networkType: 'isp',
          asn: 'AS6282',
          asnOrg: 'Fiber Optical Network LLC',
          routeCidr: '80.174.60.0/22',
          hostname: null,
          timezone: 'America/Los_Angeles',
          abuseList: [],
          ipTypeLabel: '机房',
          grade: 'C',
          status: 'region-changed',
          ipStableSince: now - (14 * 60 + 27) * 60 * 1000
        },
        totals: { blocked: 0, direct: 1 },
        agents: [
          {
            agent: 'tavro',
            bytesTotal: 0,
            blockedCount: 0,
            directCount: 1,
            healthSegments: 8,
            latencyMs: 550,
            routeMode: 'self-ip',
            activityBuckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.3, 0.7, 1]
          },
          {
            agent: 'antigravity',
            bytesTotal: 103 * 1024,
            blockedCount: 0,
            directCount: 0,
            healthSegments: 9,
            latencyMs: 450,
            routeMode: 'proxied',
            activityBuckets: [0, 0, 0, 0, 0, 0, 0, 0, 0.2, 0.5, 0.9, 1]
          },
          {
            agent: 'grok',
            bytesTotal: 0,
            blockedCount: 0,
            directCount: 0,
            healthSegments: 0
          }
        ],
        recentConnections: [
          {
            domain: 'aicode.googleapis.com',
            agent: 'antigravity',
            routeType: 'proxied',
            countryCode: 'US',
            count: 3,
            lastSeenAt: now - 4_000,
            bytesTotal: 10 * 1024,
            latencyMs: 420,
            activityBuckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.4, 0.6]
          },
          {
            domain: 'play.googleapis.com',
            agent: 'antigravity',
            routeType: 'proxied',
            countryCode: 'US',
            count: 2,
            lastSeenAt: now - 3_000,
            bytesTotal: 15 * 1024,
            latencyMs: 460
          },
          {
            domain: 'daily-cloudcode-pa.googleapis.com',
            agent: 'antigravity',
            routeType: 'proxied',
            countryCode: 'US',
            count: 5,
            lastSeenAt: now - 2_000,
            bytesTotal: 25 * 1024,
            latencyMs: 440
          },
          {
            domain: 'www.googleapis.com',
            agent: 'antigravity',
            routeType: 'proxied',
            countryCode: 'US',
            count: 1,
            lastSeenAt: now - 1_000,
            bytesTotal: 15 * 1024,
            latencyMs: 450
          }
        ],
        updatedAt: now
      }
      const api: NetworkMonitorApi = {
        getNetworkMonitorSnapshot: vi.fn(async () => muyuSnapshot),
        refreshNetworkEgress: vi.fn(async () => muyuSnapshot),
        setNetworkMonitorActive: vi.fn(),
        onNetworkMonitorUpdate: vi.fn(() => () => {})
      }
      const { container } = render(<NetworkMonitorPanel api={api} visible />)
      await screen.findAllByText('80.174.61.71')

      expect(container.querySelector('[data-network-proxy-icon]')).not.toBeNull()
      expect(container.querySelector('[data-network-signal-bars]')).not.toBeNull()
      expect(screen.getByText('Region changed')).toBeTruthy()

      expect(container.querySelector('[data-network-metrics-strip]')?.textContent).toContain(
        'Latency'
      )
      expect(container.querySelector('[data-network-metric-response]')?.textContent).toBe('550 ms')
      expect(container.querySelector('[data-network-metric-download]')?.textContent).toBe(
        '128 KB/s'
      )
      expect(container.querySelector('[data-network-metric-stable]')?.textContent).toContain('14 h')

      expect(container.querySelector('[data-network-ip-type-badge]')?.textContent).toBe('机房')
      expect(container.querySelector('[data-network-egress-location]')?.textContent).toBe(
        '美国 · Los Angeles, California'
      )
      expect(container.querySelector('[data-network-egress-registered]')?.textContent).toBe(
        'Registered: 西班牙 · Broadcast'
      )
      expect(
        container
          .querySelector('[data-network-egress-registered]')
          ?.getAttribute('data-network-broadcast')
      ).toBe('true')
      expect(container.querySelector('[data-network-egress-org]')?.textContent).toContain(
        'AIRE NETWORKS'
      )

      await act(async () => {
        fireEvent.click(container.querySelector('[data-network-copy-ip]')!)
        await Promise.resolve()
      })
      expect(writeClipboardText).toHaveBeenCalledWith('80.174.61.71')

      fireEvent.click(container.querySelector('[data-network-mask-ip]')!)
      expect(container.querySelector('[data-network-egress-ip]')?.textContent).toBe(
        '•••.•••.•••.•••'
      )
      expect(container.querySelector('[data-network-egress-line]')?.textContent).toBe(
        '•••.•••.•••.•••'
      )

      expect(container.querySelector('[data-network-details-panel]')).toBeNull()
      fireEvent.click(container.querySelector('[data-network-details-toggle]')!)
      // Expanded header hides duplicate right-side carrier label.
      expect(container.querySelector('[data-network-egress-org]')).toBeNull()

      const details = container.querySelector('[data-network-details-panel]')
      expect(details).not.toBeNull()
      expect(container.querySelector('[data-network-detail-location]')?.textContent).toBe(
        '美国 · Los Angeles, California'
      )
      expect(container.querySelector('[data-network-detail-registered]')?.textContent).toContain(
        '西班牙'
      )
      expect(container.querySelector('[data-network-detail-broadcast-tag]')?.textContent).toBe(
        'Broadcast'
      )
      expect(container.querySelector('[data-network-detail-carrier]')?.textContent).toBe(
        'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL'
      )
      expect(container.querySelector('[data-network-detail-domain]')?.textContent).toBe(
        'airenetworks.es'
      )
      expect(container.querySelector('[data-network-detail-type]')?.textContent).toBe(
        'Broadband or mobile ISP'
      )
      expect(container.querySelector('[data-network-detail-asn]')?.textContent).toContain('AS6282')
      expect(container.querySelector('[data-network-detail-asn]')?.textContent).toContain(
        'Fiber Optical Network LLC'
      )
      // Third synchronized privacy mask on route CIDR.
      expect(container.querySelector('[data-network-detail-cidr]')?.textContent).toBe(
        '•••.•••.•••.•••'
      )
      expect(container.querySelector('[data-network-detail-hostname]')?.textContent).toBe('Unknown')
      expect(container.querySelector('[data-network-detail-localtime]')?.textContent).toMatch(
        /^\d{2}:\d{2} · America\/Los_Angeles$/
      )
      expect(container.querySelector('[data-network-detail-abuse]')?.textContent).toBe('None')

      // Unmask restores real IP and CIDR in all three places.
      fireEvent.click(container.querySelector('[data-network-mask-ip]')!)
      expect(container.querySelector('[data-network-egress-line]')?.textContent).toBe(
        '80.174.61.71'
      )
      expect(container.querySelector('[data-network-egress-ip]')?.textContent).toBe('80.174.61.71')
      expect(container.querySelector('[data-network-detail-cidr]')?.textContent).toBe(
        '80.174.60.0/22'
      )

      const listHeader = container.querySelector('[data-network-list-header]')
      expect(listHeader?.textContent).toContain('Service')
      expect(listHeader?.textContent).toContain('Live')
      expect(listHeader?.textContent).toContain('Latency')
      expect(
        container.querySelectorAll('svg[data-network-sparkline] polyline').length
      ).toBeGreaterThan(0)
      expect(container.querySelector('[data-network-agent="grok"]')).toBeNull()
      expect(screen.queryByText('Not online yet')).toBeNull()
      expect(screen.queryByText('还没有联网')).toBeNull()

      const connectionRows = container.querySelectorAll('[data-network-connection]')
      expect(connectionRows.length).toBe(1)
      expect(connectionRows[0]?.textContent).toContain('googleapis.com')
      expect(connectionRows[0]?.textContent).toContain('450 ms')
    } finally {
      delete (window as { api?: unknown }).api
    }
  })

  it('renders native registered label without broadcast tag when actual and registered countries match', async () => {
    const now = Date.now()
    const nativeSnapshot: NetworkMonitorSnapshot = {
      proxyClientName: 'FlClash',
      probeLatencyMs: 120,
      downloadBytesPerSec: 0,
      egress: {
        ip: '73.162.10.5',
        countryName: '美国',
        countryCode: 'US',
        city: 'San Jose',
        region: 'California',
        registeredCountryCode: 'US',
        registeredCountryName: '美国',
        isBroadcastIp: false,
        carrierName: 'Comcast Cable Communications',
        ipTypeLabel: '原生住宅',
        grade: 'A',
        status: 'normal',
        ipStableSince: now - 60_000
      },
      totals: { blocked: 0, direct: 0 },
      agents: [],
      recentConnections: [],
      updatedAt: now
    }
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => nativeSnapshot),
      refreshNetworkEgress: vi.fn(async () => nativeSnapshot),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => () => {})
    }
    const { container } = render(<NetworkMonitorPanel api={api} visible />)
    await screen.findAllByText('73.162.10.5')

    expect(container.querySelector('[data-network-egress-location]')?.textContent).toBe(
      '美国 · San Jose, California'
    )
    expect(container.querySelector('[data-network-egress-registered]')?.textContent).toBe(
      'Registered: 美国 · Native'
    )
    expect(
      container
        .querySelector('[data-network-egress-registered]')
        ?.getAttribute('data-network-broadcast')
    ).toBe('false')

    fireEvent.click(container.querySelector('[data-network-details-toggle]')!)
    expect(container.querySelector('[data-network-detail-location]')?.textContent).toBe(
      '美国 · San Jose, California'
    )
    expect(container.querySelector('[data-network-detail-registered]')?.textContent).toBe('美国')
    expect(container.querySelector('[data-network-detail-broadcast-tag]')).toBeNull()
  })
})

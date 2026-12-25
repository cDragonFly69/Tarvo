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
          org: 'AIRE NETWORKS DEL MEDITERRANEAN',
          asn: 'AS29119',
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

      expect(container.querySelector('[data-network-metric-response]')?.textContent).toBe('550 ms')
      expect(container.querySelector('[data-network-metric-download]')?.textContent).toBe(
        '128 KB/s'
      )
      expect(container.querySelector('[data-network-metric-stable]')?.textContent).toContain('14 h')

      expect(container.querySelector('[data-network-ip-type-badge]')?.textContent).toBe('机房')
      expect(container.querySelector('[data-network-egress-location]')?.textContent).toBe(
        '美国 · Los Angeles, California'
      )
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
        '80.174.•••.•••'
      )
      expect(container.querySelector('[data-network-egress-line]')?.textContent).toBe(
        '80.174.•••.•••'
      )

      expect(container.querySelector('[data-network-details-panel]')).toBeNull()
      fireEvent.click(container.querySelector('[data-network-details-toggle]')!)
      expect(container.querySelector('[data-network-details-panel]')?.textContent).toContain(
        'AS29119'
      )

      const listHeader = container.querySelector('[data-network-list-header]')
      expect(listHeader?.textContent).toContain('Service')
      expect(listHeader?.textContent).toContain('Live')
      expect(listHeader?.textContent).toContain('Response')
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
})

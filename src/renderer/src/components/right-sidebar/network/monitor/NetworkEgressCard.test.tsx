// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NetworkMonitorSnapshot } from '../../../../../../shared/security/network-monitor-types'
import { NetworkEgressCard } from './NetworkEgressCard'

const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function makeSnapshot(overrides: Partial<NetworkMonitorSnapshot> = {}): NetworkMonitorSnapshot {
  return {
    proxyClientName: 'FlClash',
    egress: {
      ip: '80.174.61.71',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '机房',
      grade: 'C',
      status: 'normal',
      ipStableSince: Date.now() - 60_000
    },
    totals: { blocked: 0, direct: 0 },
    agents: [],
    recentConnections: [],
    updatedAt: Date.now(),
    ...overrides
  }
}

describe('NetworkEgressCard proxy app icon', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders the real PNG proxy app icon and hover title when available', () => {
    const { container } = render(
      <NetworkEgressCard
        snapshot={makeSnapshot({
          proxyAppName: 'FlClash',
          proxyAppIconDataUrl: VALID_PNG_DATA_URL
        })}
        refreshing={false}
        isolationEnabled={false}
        onRefresh={vi.fn()}
        onToggleIsolation={vi.fn()}
      />
    )

    const iconWrapper = container.querySelector('[data-network-proxy-icon]')
    const img = container.querySelector('[data-network-proxy-app-img]') as HTMLImageElement | null
    expect(iconWrapper).not.toBeNull()
    expect(iconWrapper?.getAttribute('title')).toBe('Current proxy app: FlClash')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toBe(VALID_PNG_DATA_URL)
  })

  it('falls back to the generic glyph when icon data URL is absent or unsafe', () => {
    const { container, rerender } = render(
      <NetworkEgressCard
        snapshot={makeSnapshot({
          proxyClientName: '系统直连',
          proxyAppName: undefined,
          proxyAppIconDataUrl: undefined
        })}
        refreshing={false}
        isolationEnabled={false}
        onRefresh={vi.fn()}
        onToggleIsolation={vi.fn()}
      />
    )

    expect(container.querySelector('[data-network-proxy-app-img]')).toBeNull()
    expect(container.querySelector('[data-network-proxy-icon] svg')).not.toBeNull()
    expect(container.querySelector('[data-network-proxy-icon]')?.getAttribute('title')).toBe(
      'Current proxy app'
    )

    rerender(
      <NetworkEgressCard
        snapshot={makeSnapshot({
          proxyAppName: 'FlClash',
          proxyAppIconDataUrl: 'data:image/svg+xml;base64,PHN2Zz4='
        })}
        refreshing={false}
        isolationEnabled={false}
        onRefresh={vi.fn()}
        onToggleIsolation={vi.fn()}
      />
    )

    expect(container.querySelector('[data-network-proxy-app-img]')).toBeNull()
    expect(container.querySelector('[data-network-proxy-icon] svg')).not.toBeNull()
    expect(container.querySelector('[data-network-proxy-icon]')?.getAttribute('title')).toBe(
      'Current proxy app: FlClash'
    )

    rerender(
      <NetworkEgressCard
        snapshot={makeSnapshot({
          proxyClientName: '系统代理',
          proxyAppName: undefined,
          proxyAppIconDataUrl: `data:image/png;base64,${'A'.repeat(200_000)}`
        })}
        refreshing={false}
        isolationEnabled={false}
        onRefresh={vi.fn()}
        onToggleIsolation={vi.fn()}
      />
    )

    expect(container.querySelector('[data-network-proxy-app-img]')).toBeNull()
    expect(container.querySelector('[data-network-proxy-icon]')?.getAttribute('title')).toBe(
      'Current proxy app'
    )

    rerender(
      <NetworkEgressCard
        snapshot={makeSnapshot({
          proxyClientName: '本机代理',
          proxyAppName: undefined,
          proxyAppIconDataUrl: 'data:image/png;base64,invalid base64!'
        })}
        refreshing={false}
        isolationEnabled={false}
        onRefresh={vi.fn()}
        onToggleIsolation={vi.fn()}
      />
    )

    expect(container.querySelector('[data-network-proxy-app-img]')).toBeNull()
    expect(container.querySelector('[data-network-proxy-icon]')?.getAttribute('title')).toBe(
      'Current proxy app'
    )
  })
})

// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot,
  NetworkTrafficEvent
} from '../../../../../../shared/security/network-monitor-types'
import { NetworkMonitorPanel } from './NetworkMonitorPanel'
import { formatTrafficBytes } from './network-monitor-format'

const SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: 'FlClash',
  egress: {
    ip: '91.245.92.38',
    countryName: '美国',
    countryCode: 'US',
    ipTypeLabel: '未知类型',
    grade: 'B'
  },
  totals: { blocked: 0, direct: 2 },
  agents: [
    {
      agent: 'claude',
      bytesTotal: 34.5 * 1024 * 1024,
      blockedCount: 0,
      directCount: 0,
      healthSegments: 9
    },
    { agent: 'codex', bytesTotal: 0, blockedCount: 1, directCount: 2, healthSegments: 0 }
  ],
  recentConnections: [
    {
      domain: 'api.anthropic.com',
      agent: 'claude',
      routeType: 'proxied',
      countryCode: 'US',
      count: 41,
      lastSeenAt: 2
    }
  ],
  updatedAt: 2
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('formatTrafficBytes', () => {
  it('formats byte sizes and empty state', () => {
    expect(formatTrafficBytes(0)).toBe('还没有联网')
    expect(formatTrafficBytes(185 * 1024)).toBe('185.0 KB')
    expect(formatTrafficBytes(34.5 * 1024 * 1024)).toBe('34.5 MB')
  })
})

describe('NetworkMonitorPanel', () => {
  it('renders egress card, health bars and recent connections', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    render(<NetworkMonitorPanel api={api} visible />)
    await screen.findByText('91.245.92.38 · 美国 · 未知类型 · 评分 B')
    expect(screen.getByText('FlClash')).toBeTruthy()
    expect(screen.getByText('流量 34.5 MB')).toBeTruthy()
    expect(screen.getAllByText('还没有联网').length).toBeGreaterThanOrEqual(1)
    const meter = screen.getByRole('meter', { name: 'Claude 网络健康' })
    expect(meter.getAttribute('aria-valuenow')).toBe('9')
    expect(screen.getByText('×41')).toBeTruthy()
    expect(screen.getByTitle('api.anthropic.com · 走代理')).toBeTruthy()
    expect(api.refreshNetworkEgress).toHaveBeenCalled()
  })

  it('pushes throttled updates and cleans up on hide and unmount', async () => {
    let listener: ((snap: NetworkMonitorSnapshot) => void) | undefined
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn((cb) => {
        listener = cb
        return unsubscribe
      })
    }
    const view = render(<NetworkMonitorPanel api={api} visible />)
    await screen.findByText('91.245.92.38 · 美国 · 未知类型 · 评分 B')
    act(() => {
      listener?.({
        ...SNAPSHOT,
        recentConnections: [{ ...SNAPSHOT.recentConnections[0], count: 99 }]
      })
    })
    expect(await screen.findByText('×99')).toBeTruthy()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(unsubscribe).toHaveBeenCalled()
    expect(api.setNetworkMonitorActive).toHaveBeenLastCalledWith(false)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    view.unmount()
    expect(api.setNetworkMonitorActive).toHaveBeenLastCalledWith(false)
    expect(api.setNetworkMonitorActive).toHaveBeenLastCalledWith(false)
  })

  it('writes enabled together with isolation tier when toggling full isolation', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    const shield = {
      getSnapshot: vi.fn(async () => ({ settings: { enabled: false, isolationTier: 'off' } })),
      updateSettings: vi.fn(async () => undefined)
    }
    Object.defineProperty(window, 'api', { configurable: true, value: { shield } })
    try {
      render(<NetworkMonitorPanel api={api} visible />)
      await screen.findByText('91.245.92.38 · 美国 · 未知类型 · 评分 B')
      fireEvent.click(screen.getByText('高级隔离设置'))
      fireEvent.click(screen.getByRole('switch'))
      await vi.waitFor(() =>
        expect(shield.updateSettings).toHaveBeenCalledWith({
          enabled: true,
          isolationTier: 'vm-isolation'
        })
      )
      await vi.waitFor(() =>
        expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(false)
      )
      fireEvent.click(screen.getByRole('switch'))
      await vi.waitFor(() =>
        expect(shield.updateSettings).toHaveBeenLastCalledWith({
          enabled: false,
          isolationTier: 'off'
        })
      )
    } finally {
      delete (window as { api?: unknown }).api
    }
  })

  it('does not resubscribe when event object identity changes', async () => {
    const unsubscribe = vi.fn()
    const listeners: ((s: NetworkMonitorSnapshot) => void)[] = []
    const onUpdate = vi.fn((cb: (s: NetworkMonitorSnapshot) => void) => {
      listeners.push(cb)
      return unsubscribe
    })
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: onUpdate
    }
    const view = render(<NetworkMonitorPanel api={api} visible />)
    await screen.findByText('91.245.92.38 · 美国 · 未知类型 · 评分 B')
    const firstEvent: NetworkTrafficEvent = { agent: 'claude', domain: 'x', routeType: 'direct' }
    const resnapshot = { ...SNAPSHOT, recentConnections: [], updatedAt: 3 }
    act(() => listeners.forEach((cb) => cb(resnapshot)))
    view.rerender(<NetworkMonitorPanel api={api} visible />)
    expect(onUpdate).toHaveBeenCalledTimes(1)
    void firstEvent
  })
})

// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot,
  NetworkTrafficEvent
} from '../../../../../../shared/security/network-monitor-types'
import { NetworkMonitorPanel } from './NetworkMonitorPanel'
import {
  agentShowsNetworkActivity,
  formatRegionWithCode,
  formatTrafficBytes,
  regionNameFromCode,
  selectVisibleNetworkAgents
} from './network-monitor-format'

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
      lastSeenAt: 2,
      bytesTotal: 185 * 1024
    },
    {
      domain: 'oauth2.googleapis.com',
      agent: 'antigravity',
      routeType: 'proxied',
      countryCode: 'ES',
      count: 12,
      lastSeenAt: 1,
      bytesTotal: 0
    }
  ],
  updatedAt: 2
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const idleAgent = (
  agent: NetworkMonitorSnapshot['agents'][number]['agent']
): NetworkMonitorSnapshot['agents'][number] => ({
  agent,
  bytesTotal: 0,
  blockedCount: 0,
  directCount: 0,
  healthSegments: 0
})

describe('agentShowsNetworkActivity', () => {
  it('keeps an agent when any traffic, request, block, direct count, active bucket, or latency is present', () => {
    const idle = idleAgent('grok')
    expect(agentShowsNetworkActivity(idle)).toBe(false)
    expect(agentShowsNetworkActivity({ ...idle, activityBuckets: [0, 0, 0, 0] })).toBe(false)
    expect(agentShowsNetworkActivity({ ...idle, latencyMs: null })).toBe(false)
    expect(agentShowsNetworkActivity({ ...idle, latencyMs: 0 })).toBe(false)
    expect(agentShowsNetworkActivity({ ...idle, bytesTotal: 1 })).toBe(true)
    expect(agentShowsNetworkActivity({ ...idle, blockedCount: 1 })).toBe(true)
    expect(agentShowsNetworkActivity({ ...idle, directCount: 1 })).toBe(true)
    expect(agentShowsNetworkActivity({ ...idle, activityBuckets: [0, 0.5, 0] })).toBe(true)
    expect(agentShowsNetworkActivity({ ...idle, latencyMs: 18 })).toBe(true)
    expect(agentShowsNetworkActivity(idle, { requests: 2, bytes: 0 })).toBe(true)
    expect(agentShowsNetworkActivity(idle, { requests: 0, bytes: 32 })).toBe(true)
  })
})

describe('selectVisibleNetworkAgents', () => {
  it('shows nobody when every agent is still idle', () => {
    const agents = [idleAgent('claude'), idleAgent('codex'), idleAgent('grok')]
    expect(selectVisibleNetworkAgents(agents, [])).toEqual([])
  })

  it('keeps a provider that already has a connection row when its counters are still zero', () => {
    const agents = [idleAgent('claude'), idleAgent('codex'), idleAgent('grok')]
    const shown = selectVisibleNetworkAgents(agents, [
      {
        domain: 'api.x.ai',
        agent: 'grok',
        routeType: 'proxied',
        countryCode: 'US',
        count: 0,
        lastSeenAt: 1,
        bytesTotal: 0
      }
    ]).map((entry) => entry.agent)
    expect(shown).toEqual(['grok'])
  })

  it('ignores a non-numeric request count instead of hiding every provider', () => {
    const agents = [idleAgent('claude'), idleAgent('grok')]
    const shown = selectVisibleNetworkAgents(agents, [
      {
        domain: 'api.x.ai',
        agent: 'grok',
        routeType: 'direct',
        countryCode: 'US',
        count: Number.NaN,
        lastSeenAt: 1,
        bytesTotal: 0
      }
    ]).map((entry) => entry.agent)
    expect(shown).toEqual(['grok'])
  })
})

describe('formatTrafficBytes', () => {
  it('formats byte sizes without idle placeholder text', () => {
    expect(formatTrafficBytes(0)).toBe('0 B')
    expect(formatTrafficBytes(185 * 1024)).toBe('185 KB')
    expect(formatTrafficBytes(34.5 * 1024 * 1024)).toBe('34.5 MB')
  })
})

describe('regionNameFromCode', () => {
  it('turns exit country codes into plain Chinese names and keeps unknown codes readable', () => {
    expect(regionNameFromCode('ES')).toBe('西班牙')
    expect(regionNameFromCode('US')).toBe('美国')
    expect(regionNameFromCode('JP')).toBe('日本')
    expect(regionNameFromCode('SG')).toBe('新加坡')
    expect(regionNameFromCode('es')).toBe('西班牙')
    expect(regionNameFromCode('QQ')).toBe('QQ')
    expect(regionNameFromCode('ZZ')).toBe('未知地区')
    expect(regionNameFromCode('')).toBe('未知地区')
    expect(regionNameFromCode('--')).toBe('未知地区')
    expect(formatRegionWithCode('ES')).toBe('西班牙 (ES)')
    expect(formatRegionWithCode('')).toBe('未知地区')
  })
})

describe('NetworkMonitorPanel', () => {
  it('renders egress card, active agent rows and recent connections without idle placeholders', async () => {
    const snapshot: NetworkMonitorSnapshot = {
      ...SNAPSHOT,
      agents: [{ ...idleAgent('tavro'), latencyMs: 24, routeMode: 'self-ip' }, ...SNAPSHOT.agents]
    }
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => snapshot),
      refreshNetworkEgress: vi.fn(async () => snapshot),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    render(<NetworkMonitorPanel api={api} visible />)
    await screen.findAllByText('91.245.92.38')
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy()
    expect(screen.getByText('美国, grade B')).toBeTruthy()
    expect(screen.getByText('34.5 MB')).toBeTruthy()
    expect(screen.getAllByText('24 ms').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Not online yet')).toBeNull()
    expect(screen.queryByText('Not connected yet')).toBeNull()
    expect(screen.queryByText('还没有联网')).toBeNull()
    expect(screen.getByText('Your own IP').closest('[data-network-agent="tavro"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="claude"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="codex"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="antigravity"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="grok"]')).toBeNull()
    expect(document.querySelector('[data-network-agent="deepseek"]')).toBeNull()
    expect(document.querySelector('[data-network-agent="zcode"]')).toBeNull()
    expect(document.querySelector('[data-network-settings-panel]')).toBeNull()
    fireEvent.click(document.querySelector('[data-network-agent-expand="claude"]')!)
    expect(screen.getByTitle('anthropic.com · 经代理转发（安全）')).toBeTruthy()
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
    await screen.findAllByText('91.245.92.38')
    fireEvent.click(document.querySelector('[data-network-agent-expand="claude"]')!)
    fireEvent.click(screen.getByTitle('anthropic.com · 经代理转发（安全）'))
    act(() => {
      listener?.({
        ...SNAPSHOT,
        recentConnections: [{ ...SNAPSHOT.recentConnections[0], count: 99 }]
      })
    })
    expect((await screen.findAllByText('×99')).length).toBeGreaterThanOrEqual(1)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(unsubscribe).toHaveBeenCalled()
    expect(api.setNetworkMonitorActive).toHaveBeenLastCalledWith(false)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    view.unmount()
    expect(api.setNetworkMonitorActive).toHaveBeenLastCalledWith(false)
  })

  it('omits the removed full-isolation switch and VM setup callout from the settings drawer', async () => {
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => vi.fn())
    }
    render(<NetworkMonitorPanel api={api} visible />)
    await screen.findAllByText('91.245.92.38')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(
      screen.queryByRole('switch', { name: 'Full isolation (separate virtual environment)' })
    ).toBeNull()
    expect(screen.queryByTestId('network-vm-setup-btn')).toBeNull()
  })

  it('expands one connection on click, collapses on a second click and switches rows', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    const { container } = render(<NetworkMonitorPanel api={api} visible />)
    await screen.findAllByText('91.245.92.38')
    fireEvent.click(container.querySelector('[data-network-agent-expand="claude"]')!)
    fireEvent.click(container.querySelector('[data-network-agent-expand="antigravity"]')!)
    const rowA = screen.getByTitle('anthropic.com · 经代理转发（安全）')
    const rowB = screen.getByTitle('googleapis.com · 经代理转发（安全）')
    expect(rowA.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelectorAll('[data-network-connection][data-expanded=true]').length).toBe(
      0
    )

    fireEvent.click(rowA)
    expect(rowA.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelectorAll('[data-network-connection][data-expanded=true]').length).toBe(
      1
    )
    const detailA = rowA.closest('li')!.querySelector('[data-network-connection-detail]')!
    expect(detailA.textContent).toContain('api.anthropic.com')
    expect(detailA.textContent).toContain('Agent')
    expect(detailA.textContent).toContain('Claude')
    expect(detailA.textContent).toContain('经代理转发（安全）')
    expect(detailA.textContent).toContain('Exit region')
    expect(detailA.textContent).toContain('美国 (US)')
    expect(detailA.textContent).toContain('Requests')
    expect(detailA.textContent).toContain('×41')
    expect(detailA.textContent).toContain('185 KB')
    expect(detailA.textContent).toContain('Last seen')
    expect(
      within(detailA.parentElement as HTMLElement).getByRole('button', { name: 'Copy domain' })
    ).toBeTruthy()

    fireEvent.click(rowA)
    expect(rowA.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelectorAll('[data-network-connection][data-expanded=true]').length).toBe(
      0
    )

    fireEvent.click(rowB)
    expect(rowB.getAttribute('aria-expanded')).toBe('true')
    expect(rowA.getAttribute('aria-expanded')).toBe('false')
    const detailB = rowB.closest('li')!.querySelector('[data-network-connection-detail]')!
    expect(detailB.textContent).toContain('西班牙 (ES)')
    expect(detailB.textContent).toContain('Antigravity')
    expect(detailB.textContent).toContain('No traffic recorded yet')

    fireEvent.click(rowA)
    expect(rowA.getAttribute('aria-expanded')).toBe('true')
    expect(rowB.getAttribute('aria-expanded')).toBe('false')
    expect(
      rowA.closest('li')!.querySelector('[data-network-connection-detail]')!.textContent
    ).toContain('美国 (US)')
  })

  it('shows plain Chinese region names in the row tail and copies the full domain', async () => {
    const longDomain = 'antigravity-cli-auto-updater-9741f2b6c8d34e5f9a0b1c2d3e4f5a6b.example.com'
    const snapshot: NetworkMonitorSnapshot = {
      ...SNAPSHOT,
      recentConnections: [
        { ...SNAPSHOT.recentConnections[0], domain: longDomain, bytesTotal: 2048 },
        { ...SNAPSHOT.recentConnections[1], countryCode: '' }
      ]
    }
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => snapshot),
      refreshNetworkEgress: vi.fn(async () => snapshot),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    const writeClipboardText = vi.fn(async () => {})
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { ui: { writeClipboardText } }
    })
    try {
      render(<NetworkMonitorPanel api={api} visible />)
      await screen.findAllByText('91.245.92.38')
      expect(screen.queryByText('US')).toBeNull()
      fireEvent.click(document.querySelector('[data-network-agent-expand="claude"]')!)
      const row = screen.getByTitle('example.com · 经代理转发（安全）')
      fireEvent.click(row)
      const detail = row
        .closest('li')!
        .querySelector('[data-network-connection-detail]') as HTMLElement
      expect(detail.textContent).toContain(longDomain)
      expect(detail.textContent).toContain('2 KB')
      expect(detail.textContent).toContain('美国 (US)')
      const copyButton = within(detail.parentElement as HTMLElement).getByRole('button', {
        name: 'Copy domain'
      })
      fireEvent.click(copyButton)
      await vi.waitFor(() => expect(writeClipboardText).toHaveBeenCalledWith(longDomain))
      await vi.waitFor(() =>
        expect(
          within(detail.parentElement as HTMLElement).getByRole('button', { name: 'Domain copied' })
        ).toBeTruthy()
      )
      expect(within(detail.parentElement as HTMLElement).getByText('Copied')).toBeTruthy()
    } finally {
      delete (window as { api?: unknown }).api
    }
  })

  it('keeps snapshot identities stable across re-renders for selector safety', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    const view = render(<NetworkMonitorPanel api={api} visible />)
    await screen.findAllByText('91.245.92.38')
    const firstList = view.container.querySelector('[data-network-agent-list]') as HTMLElement
    fireEvent.click(view.container.querySelector('[data-network-agent-expand="claude"]')!)
    fireEvent.click(view.container.querySelector('[data-network-agent-expand="antigravity"]')!)
    view.rerender(<NetworkMonitorPanel api={api} visible />)
    expect(view.container.querySelector('[data-network-agent-list]')).toBe(firstList)
    expect(firstList.querySelectorAll('[data-network-connection]').length).toBe(2)
  })

  it('does not remount connection details when the snapshot refreshes with the same rows', async () => {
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
    render(<NetworkMonitorPanel api={api} visible />)
    await screen.findAllByText('91.245.92.38')
    fireEvent.click(document.querySelector('[data-network-agent-expand="claude"]')!)
    const row = screen.getByTitle('anthropic.com · 经代理转发（安全）')
    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    act(() => {
      listener?.({
        ...SNAPSHOT,
        recentConnections: SNAPSHOT.recentConnections.map((item) => ({
          ...item,
          count: item.count + 1
        }))
      })
    })
    const refreshedRow = screen.getByTitle('anthropic.com · 经代理转发（安全）')
    expect(refreshedRow.getAttribute('aria-expanded')).toBe('true')
    expect(
      refreshedRow.closest('li')!.querySelector('[data-network-connection-detail]')!.textContent
    ).toContain('Claude')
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
    await screen.findAllByText('91.245.92.38')
    const firstEvent: NetworkTrafficEvent = { agent: 'claude', domain: 'x', routeType: 'direct' }
    const resnapshot = { ...SNAPSHOT, recentConnections: [], updatedAt: 3 }
    act(() => listeners.forEach((cb) => cb(resnapshot)))
    view.rerender(<NetworkMonitorPanel api={api} visible />)
    expect(onUpdate).toHaveBeenCalledTimes(1)
    void firstEvent
  })

  it('hides idle agents and only shows agents with real traffic, connections, or active buckets', async () => {
    const snapshot: NetworkMonitorSnapshot = {
      ...SNAPSHOT,
      agents: [
        { ...idleAgent('claude'), bytesTotal: 34.5 * 1024 * 1024, healthSegments: 9 },
        idleAgent('grok'),
        { ...idleAgent('deepseek'), activityBuckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.4, 0.8] },
        idleAgent('zcode'),
        idleAgent('cursor')
      ],
      recentConnections: []
    }
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => snapshot),
      refreshNetworkEgress: vi.fn(async () => snapshot),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => vi.fn())
    }
    const { container } = render(<NetworkMonitorPanel api={api} visible />)
    await screen.findByText('34.5 MB')
    const shown = Array.from(container.querySelectorAll('[data-network-agent]')).map((row) =>
      row.getAttribute('data-network-agent')
    )
    expect(shown).toEqual(['claude', 'deepseek'])
    expect(screen.queryByText('Cursor')).toBeNull()
    expect(screen.queryByText('Grok')).toBeNull()
    expect(screen.queryByText('ZCode')).toBeNull()
    expect(screen.getByText('DeepSeek Harness')).toBeTruthy()
    expect(screen.queryByText('还没有联网')).toBeNull()
    expect(screen.queryByText('Not online yet')).toBeNull()
    expect(screen.queryByText('Not connected yet')).toBeNull()
  })

  it('collapses the agent list while idle and reveals a row only after real traffic arrives', async () => {
    let listener: ((snap: NetworkMonitorSnapshot) => void) | undefined
    const idleSnapshot: NetworkMonitorSnapshot = {
      ...SNAPSHOT,
      agents: [idleAgent('tavro'), idleAgent('claude'), idleAgent('zcode')],
      recentConnections: []
    }
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => idleSnapshot),
      refreshNetworkEgress: vi.fn(async () => idleSnapshot),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn((cb) => {
        listener = cb
        return vi.fn()
      })
    }
    render(<NetworkMonitorPanel api={api} visible />)
    await screen.findAllByText('91.245.92.38')
    expect(document.querySelector('[data-network-agent-list]')).toBeNull()
    expect(document.querySelectorAll('[data-network-agent]').length).toBe(0)
    expect(screen.queryByText('还没有联网')).toBeNull()
    expect(screen.queryByText('Not online yet')).toBeNull()
    expect(screen.queryByText('Not connected yet')).toBeNull()
    act(() => {
      listener?.({
        ...idleSnapshot,
        agents: [
          idleAgent('tavro'),
          { ...idleAgent('claude'), bytesTotal: 4096, routeMode: 'proxied' },
          idleAgent('zcode')
        ]
      })
    })
    expect(await screen.findByText('4 KB')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="claude"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="tavro"]')).toBeNull()
    expect(document.querySelector('[data-network-agent="zcode"]')).toBeNull()
  })
})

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
    const ownIp = screen.getByText('Your own IP')
    expect(ownIp.className).toContain('text-amber-600')
    expect(ownIp.className).toContain('dark:text-amber-400')
    expect(document.querySelector('[data-network-agent="tavro"] span.bg-neutral-900')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="claude"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="codex"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="antigravity"]')).toBeTruthy()
    expect(document.querySelector('[data-network-agent="grok"]')).toBeNull()
    expect(document.querySelector('[data-network-agent="deepseek"]')).toBeNull()
    expect(document.querySelector('[data-network-agent="zcode"]')).toBeNull()
    expect(document.querySelector('[data-network-settings-panel]')).toBeNull()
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
    expect(api.setNetworkMonitorActive).toHaveBeenLastCalledWith(false)
  })

  it('toggles full isolation through the shared shield API and reflects what the store saved', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    let saved = { enabled: false, isolationTier: 'off' }
    const getShieldSnapshot = vi.fn(async () => ({ settings: saved }))
    const updateShieldSettings = vi.fn(async (patch: Partial<typeof saved>) => {
      saved = { ...saved, ...patch }
      return { settings: saved }
    })
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { shield: { getShieldSnapshot, updateShieldSettings } }
    })
    try {
      render(<NetworkMonitorPanel api={api} visible />)
      await screen.findAllByText('91.245.92.38')
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
      const toggle = screen.getByRole('switch', {
        name: 'Full isolation (separate virtual environment)'
      })
      expect((toggle as HTMLInputElement).checked).toBe(false)
      fireEvent.click(toggle)
      await vi.waitFor(() =>
        expect(updateShieldSettings).toHaveBeenCalledWith({
          enabled: true,
          isolationTier: 'vm-isolation'
        })
      )
      await vi.waitFor(() =>
        expect(
          screen
            .getByRole('switch', { name: 'Full isolation (separate virtual environment)' })
            .hasAttribute('disabled')
        ).toBe(false)
      )
      expect(
        (
          screen.getByRole('switch', {
            name: 'Full isolation (separate virtual environment)'
          }) as HTMLInputElement
        ).checked
      ).toBe(true)
      expect(
        screen.getByText('On. This chat and later ones run in a separate isolated environment.')
      ).toBeTruthy()
      fireEvent.click(
        screen.getByRole('switch', { name: 'Full isolation (separate virtual environment)' })
      )
      await vi.waitFor(() =>
        expect(updateShieldSettings).toHaveBeenLastCalledWith({
          enabled: false,
          isolationTier: 'off'
        })
      )
      await vi.waitFor(() =>
        expect(
          (
            screen.getByRole('switch', {
              name: 'Full isolation (separate virtual environment)'
            }) as HTMLInputElement
          ).checked
        ).toBe(false)
      )
      expect(saved).toEqual({ enabled: false, isolationTier: 'off' })
    } finally {
      delete (window as { api?: unknown }).api
    }
  })

  it('does not flip the switch when the store rejects the write', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        shield: {
          getShieldSnapshot: vi.fn(async () => ({
            settings: { enabled: false, isolationTier: 'off' }
          })),
          updateShieldSettings: vi.fn(async () => {
            throw new Error('ipc failed')
          })
        }
      }
    })
    try {
      render(<NetworkMonitorPanel api={api} visible />)
      await screen.findAllByText('91.245.92.38')
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
      fireEvent.click(
        screen.getByRole('switch', { name: 'Full isolation (separate virtual environment)' })
      )
      await screen.findByRole('alert')
      expect(
        (
          screen.getByRole('switch', {
            name: 'Full isolation (separate virtual environment)'
          }) as HTMLInputElement
        ).checked
      ).toBe(false)
    } finally {
      delete (window as { api?: unknown }).api
    }
  })

  it('keeps the user toggle when the initial isolation read resolves late', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    let resolveInitial!: (snap: { settings: { enabled: boolean; isolationTier: string } }) => void
    let saved = { enabled: false, isolationTier: 'off' }
    const getShieldSnapshot = vi.fn(
      () =>
        new Promise<{ settings: { enabled: boolean; isolationTier: string } }>((resolve) => {
          resolveInitial = resolve
        })
    )
    const updateShieldSettings = vi.fn(async (patch: Partial<typeof saved>) => {
      saved = { ...saved, ...patch }
      return { settings: saved }
    })
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { shield: { getShieldSnapshot, updateShieldSettings } }
    })
    try {
      render(<NetworkMonitorPanel api={api} visible />)
      await screen.findAllByText('91.245.92.38')
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
      const toggle = (): HTMLInputElement =>
        screen.getByRole('switch', {
          name: 'Full isolation (separate virtual environment)'
        }) as HTMLInputElement
      fireEvent.click(toggle())
      await vi.waitFor(() =>
        expect(updateShieldSettings).toHaveBeenCalledWith({
          enabled: true,
          isolationTier: 'vm-isolation'
        })
      )
      await vi.waitFor(() => expect(toggle().checked).toBe(true))
      await act(async () => {
        resolveInitial({ settings: { enabled: false, isolationTier: 'off' } })
      })
      expect(toggle().checked).toBe(true)
    } finally {
      delete (window as { api?: unknown }).api
    }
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
    const rowA = screen.getByTitle('anthropic.com · 经代理转发（安全）')
    const rowB = screen.getByTitle('googleapis.com · 经代理转发（安全）')
    expect(rowA.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelectorAll('[data-network-connection-detail]').length).toBe(2)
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
    expect(detailA.textContent).toContain('归属智能体')
    expect(detailA.textContent).toContain('Claude')
    expect(detailA.textContent).toContain('经代理转发（安全）')
    expect(detailA.textContent).toContain('出口地区')
    expect(detailA.textContent).toContain('美国 (US)')
    expect(detailA.textContent).toContain('请求次数')
    expect(detailA.textContent).toContain('×41')
    expect(detailA.textContent).toContain('185 KB')
    expect(detailA.textContent).toContain('最近连接')
    expect(
      within(detailA.parentElement as HTMLElement).getByRole('button', { name: '复制域名' })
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
    expect(detailB.textContent).toContain('还没有采到流量')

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
      const row = screen.getByTitle('example.com · 经代理转发（安全）')
      fireEvent.click(row)
      const detail = row
        .closest('li')!
        .querySelector('[data-network-connection-detail]') as HTMLElement
      expect(detail.textContent).toContain(longDomain)
      expect(detail.textContent).toContain('2 KB')
      expect(detail.textContent).toContain('美国 (US)')
      const copyButton = within(detail.parentElement as HTMLElement).getByRole('button', {
        name: '复制域名'
      })
      fireEvent.click(copyButton)
      await vi.waitFor(() => expect(writeClipboardText).toHaveBeenCalledWith(longDomain))
      await vi.waitFor(() =>
        expect(
          within(detail.parentElement as HTMLElement).getByRole('button', { name: '已复制域名' })
        ).toBeTruthy()
      )
      expect(within(detail.parentElement as HTMLElement).getByText('已复制')).toBeTruthy()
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
    const firstList = view.container.querySelector('[data-network-recent-list]') as HTMLElement
    view.rerender(<NetworkMonitorPanel api={api} visible />)
    expect(view.container.querySelector('[data-network-recent-list]')).toBe(firstList)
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

  it('starts one-click setup from the network panel and keeps retry until isolation is ready', async () => {
    const unsubscribe = vi.fn()
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => unsubscribe)
    }
    let saved = { enabled: false, isolationTier: 'off' }
    const runtime = {
      available: false,
      backend: 'orbstack' as const,
      version: '2',
      vmName: 'orbstack',
      state: 'running' as const,
      installHint: '',
      installedAppName: 'OrbStack' as const
    }
    let resolveSetup!: (value: unknown) => void
    const setupShieldVmIsolation = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSetup = resolve
        })
    )
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        shield: {
          getShieldSnapshot: vi.fn(async () => ({ settings: saved })),
          updateShieldSettings: vi.fn(async (patch: Partial<typeof saved>) => {
            saved = { ...saved, ...patch }
            return { settings: saved }
          }),
          probeShieldVmRuntime: vi.fn(async () => runtime),
          setupShieldVmIsolation,
          getShieldVmSetupProgress: vi.fn(async () => null),
          openShieldVmInstallPage: vi.fn(async () => ({ ok: true }))
        }
      }
    })
    try {
      render(<NetworkMonitorPanel api={api} visible />)
      await screen.findAllByText('91.245.92.38')
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
      fireEvent.click(
        screen.getByRole('switch', { name: 'Full isolation (separate virtual environment)' })
      )
      await screen.findByTestId('network-vm-progress')
      expect(screen.getByTestId('network-vm-setup-btn').hasAttribute('disabled')).toBe(true)
      expect(setupShieldVmIsolation).toHaveBeenCalledTimes(1)
      resolveSetup({
        runId: 'fail',
        active: false,
        step: 'failed',
        stepIndex: 2,
        totalSteps: 3,
        message: '网络连接异常，请检查本地代理或网络后重试。',
        error: '网络连接异常，请检查本地代理或网络后重试。',
        updatedAt: 1
      })
      expect((await screen.findByTestId('network-vm-error')).textContent).toContain('网络连接异常')
      const retry = screen.getByTestId('network-vm-setup-btn')
      expect(retry.textContent).toContain('重试配置')
      fireEvent.click(retry)
      await vi.waitFor(() => expect(setupShieldVmIsolation).toHaveBeenCalledTimes(2))
      resolveSetup({
        runId: 'done',
        active: false,
        step: 'completed',
        stepIndex: 3,
        totalSteps: 3,
        message: '隔离环境已经准备好',
        vmRuntime: { ...runtime, available: true },
        snapshot: {
          settings: { enabled: true, isolationTier: 'vm-isolation' },
          health: { vmRuntime: { ...runtime, available: true } }
        },
        updatedAt: 2
      })
      await vi.waitFor(() => expect(screen.queryByTestId('network-vm-setup-btn')).toBeNull())
    } finally {
      delete (window as { api?: unknown }).api
    }
  })

  it('shows the setup button for an already enabled isolation switch without starting setup', async () => {
    const api: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
      refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => vi.fn())
    }
    const setupShieldVmIsolation = vi.fn()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        shield: {
          getShieldSnapshot: vi.fn(async () => ({
            settings: { enabled: true, isolationTier: 'vm-isolation' }
          })),
          updateShieldSettings: vi.fn(),
          probeShieldVmRuntime: vi.fn(async () => ({
            available: false,
            backend: 'orbstack',
            version: null,
            vmName: null,
            state: 'running',
            installHint: '',
            installedAppName: 'OrbStack'
          })),
          setupShieldVmIsolation,
          getShieldVmSetupProgress: vi.fn(async () => null)
        }
      }
    })
    try {
      render(<NetworkMonitorPanel api={api} visible />)
      expect((await screen.findByTestId('network-vm-setup-btn')).textContent).toContain(
        '一键配置隔离环境'
      )
      expect(setupShieldVmIsolation).not.toHaveBeenCalled()
    } finally {
      delete (window as { api?: unknown }).api
    }
  })
})

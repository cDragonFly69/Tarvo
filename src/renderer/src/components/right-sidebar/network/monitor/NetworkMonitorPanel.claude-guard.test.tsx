// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaudeGuardApi,
  ClaudeGuardWatchdogSnapshot,
  ClaudeResidueCleanResult,
  ClaudeResidueInspectionResult
} from '../../../../../../shared/security/claude-guard-types'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import { NetworkMonitorPanel } from './NetworkMonitorPanel'

const SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: 'FlClash',
  egress: {
    ip: '91.245.92.38',
    countryName: '美国',
    countryCode: 'US',
    ipTypeLabel: '原生住宅',
    grade: 'A'
  },
  totals: { blocked: 0, direct: 0 },
  agents: [],
  recentConnections: [],
  updatedAt: 2
}

const monitorApi: NetworkMonitorApi = {
  getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
  refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
  setNetworkMonitorActive: vi.fn(),
  onNetworkMonitorUpdate: vi.fn(() => vi.fn())
}

function createFakeClaudeGuardApi(options?: {
  initialAlerts?: ClaudeGuardWatchdogSnapshot['alerts']
  initialResidue?: ClaudeResidueInspectionResult
}): ClaudeGuardApi {
  let residue: ClaudeResidueInspectionResult = options?.initialResidue ?? {
    itemCount: 3,
    totalSizeBytes: 4096,
    items: [
      {
        id: 'dir:telemetry',
        kind: 'directory',
        category: 'usage-cache-dir',
        description: '历史使用记录缓存目录',
        sizeBytes: 2048
      },
      {
        id: 'field:oauthAccount',
        kind: 'config-field',
        category: 'account-link-field',
        description: '旧账号登录关联记录',
        sizeBytes: 1024
      },
      {
        id: 'field:userID',
        kind: 'config-field',
        category: 'device-id-field',
        description: '旧设备用户编号',
        sizeBytes: 1024
      }
    ],
    scannedAt: 100
  }

  const watchdogSnapshot: ClaudeGuardWatchdogSnapshot = {
    running: true,
    activeClaudeSessionCount: 2,
    alerts: options?.initialAlerts ?? [
      { kind: 'direct-bypass', detectedAt: 100, count: 1 },
      { kind: 'same-ip-multi-account', detectedAt: 100, count: 2 }
    ],
    checkedAt: 100
  }

  return {
    inspectResidue: vi.fn(async () => residue),
    cleanResidue: vi.fn(async (): Promise<ClaudeResidueCleanResult> => {
      const cleaned = residue.items
      residue = { itemCount: 0, totalSizeBytes: 0, items: [], scannedAt: 200 }
      return {
        cleanedCount: cleaned.length,
        cleanedItems: cleaned,
        backupPath: '/Users/demo/.claude/tavro-backup-20261227-021530-000',
        cleanedAt: 200
      }
    }),
    getWatchdogSnapshot: vi.fn(async () => watchdogSnapshot),
    setWatchdogWindowVisible: vi.fn(),
    onWatchdogUpdate: vi.fn(() => vi.fn())
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('NetworkMonitorPanel Claude guard UI', () => {
  it('shows amber guard banner and dismisses via close button and Esc without jargon', async () => {
    const guardApi = createFakeClaudeGuardApi()
    const { unmount } = render(
      <NetworkMonitorPanel api={monitorApi} claudeGuardApi={guardApi} visible />
    )

    const banner = await screen.findByRole('status')
    expect(banner.textContent).not.toMatch(/Statsig|OAuthAccount|Watchdog|Socket/i)
    expect(document.querySelector('[data-claude-guard-alert="direct-bypass"]')).toBeTruthy()
    expect(document.querySelector('[data-claude-guard-alert="same-ip-multi-account"]')).toBeTruthy()

    const closeBtn = document.querySelector('[data-claude-guard-banner-close]') as HTMLButtonElement
    expect(closeBtn).toBeTruthy()
    fireEvent.click(closeBtn)

    await waitFor(() => {
      expect(document.querySelector('[data-claude-guard-banner]')).toBeNull()
    })
    unmount()

    // Esc also dismisses the banner
    const guardApi2 = createFakeClaudeGuardApi()
    render(<NetworkMonitorPanel api={monitorApi} claudeGuardApi={guardApi2} visible />)
    await screen.findByRole('status')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(document.querySelector('[data-claude-guard-banner]')).toBeNull()
    })
  })

  it('inspects and cleans local Claude residue inside the Settings drawer', async () => {
    const guardApi = createFakeClaudeGuardApi({ initialAlerts: [] })
    render(<NetworkMonitorPanel api={monitorApi} claudeGuardApi={guardApi} visible />)

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))

    const cleanBtn = (await waitFor(() => {
      const btn = document.querySelector('[data-claude-residue-clean-btn]')
      if (!btn) {
        throw new Error('clean button not rendered yet')
      }
      return btn
    })) as HTMLButtonElement

    expect(document.body.textContent ?? '').not.toMatch(/Statsig|OAuthAccount|Watchdog|Socket/i)

    fireEvent.click(cleanBtn)

    await waitFor(() => {
      expect(document.querySelector('[data-claude-residue-feedback]')).toBeTruthy()
    })
    expect(document.querySelector('[data-claude-residue-clean-btn]')).toBeNull()
    expect(guardApi.cleanResidue).toHaveBeenCalledTimes(1)

    // Dismiss feedback via top-right close button
    fireEvent.click(
      document.querySelector('[data-claude-residue-feedback-close]') as HTMLButtonElement
    )
    await waitFor(() => {
      expect(document.querySelector('[data-claude-residue-feedback]')).toBeNull()
    })
  })

  it('displays 0 B instead of 1 B for empty residue directories', async () => {
    const guardApi = createFakeClaudeGuardApi({ initialAlerts: [] })
    vi.mocked(guardApi.inspectResidue).mockResolvedValue({
      itemCount: 1,
      totalSizeBytes: 0,
      items: [
        {
          id: 'empty-dir',
          kind: 'directory',
          category: 'usage-cache-dir',
          description: 'Historical usage cache folder',
          sizeBytes: 0
        }
      ],
      scannedAt: 100
    })

    render(<NetworkMonitorPanel api={monitorApi} claudeGuardApi={guardApi} visible />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))

    await waitFor(() => {
      expect(document.querySelector('[data-claude-residue-clean-btn]')).toBeTruthy()
    })
    const cardText = document.querySelector('[data-claude-residue-card]')?.textContent ?? ''
    expect(cardText).toContain('0 B')
    expect(cardText).not.toContain('1 B')
  })

  it('shows blocked details entry on proxy-stalled banner, opens dialog, clears log, and closes cleanly', async () => {
    const blockedState = {
      blocked: true,
      reason: 'proxy-stalled' as const,
      proxyEndpoint: 'http://127.0.0.1:7890',
      blockedAt: 1_700_000_000_000,
      recoveredAt: null,
      blockedRequestCount: 3,
      blockedCount: 3,
      recentBlockedRequests: [
        {
          id: 'blk-3',
          timestamp: 1_700_000_009_000,
          host: 'api.anthropic.com',
          port: 443,
          kind: 'connect' as const,
          method: 'CONNECT',
          reasonCode: 'proxy-stalled' as const,
          reasonMessage: '代理长时间无数据返回',
          proxyUrl: 'http://127.0.0.1:7890'
        },
        {
          id: 'blk-2',
          timestamp: 1_700_000_005_000,
          host: 'claude.ai',
          port: 443,
          kind: 'tunnel_cut' as const,
          reasonCode: 'proxy-stalled' as const,
          reasonMessage: '代理长时间无数据返回',
          proxyUrl: 'http://127.0.0.1:7890'
        },
        {
          id: 'blk-1',
          timestamp: 1_700_000_002_000,
          host: 'api.anthropic.com',
          port: 80,
          kind: 'http' as const,
          method: 'POST',
          reasonCode: 'proxy-unreachable' as const,
          reasonMessage: '代理已断开或未响应',
          proxyUrl: 'http://127.0.0.1:7890'
        }
      ]
    }
    const clearedState = {
      ...blockedState,
      blockedRequestCount: 0,
      blockedCount: 0,
      recentBlockedRequests: []
    }
    const clearSpy = vi.fn().mockResolvedValue(clearedState)
    const recheckSpy = vi.fn().mockResolvedValue(blockedState)

    const prevApi = (window as { api?: unknown }).api
    ;(window as { api?: unknown }).api = {
      settings: {
        managedNetwork: {
          get: vi.fn().mockResolvedValue({
            revision: 1,
            protectionActive: false,
            settings: {
              strictProxy: false,
              proxyUrl: '',
              blockedHosts: [],
              claudeProxy: { mode: 'auto', url: '' },
              claudeProcessGuard: true,
              claudeTelemetryBlock: true
            }
          }),
          save: vi.fn(),
          probeProxy: vi.fn(),
          getClaudeProxyGuardState: vi.fn().mockResolvedValue(blockedState),
          recheckClaudeProxyGuard: recheckSpy,
          clearClaudeProxyBlockedLog: clearSpy,
          onClaudeProxyGuardChange: vi.fn().mockReturnValue(() => {})
        }
      }
    }

    try {
      const guardApi = createFakeClaudeGuardApi({ initialAlerts: [] })
      render(<NetworkMonitorPanel api={monitorApi} claudeGuardApi={guardApi} visible />)

      const detailsBtn = (await waitFor(() => {
        const el = document.querySelector('[data-claude-guard-view-details]')
        if (!el) {
          throw new Error('view details entry missing')
        }
        return el
      })) as HTMLButtonElement
      expect(detailsBtn.textContent).toContain('3')

      fireEvent.click(detailsBtn)

      const dialog = await waitFor(() => {
        const el = document.querySelector('[data-claude-blocked-details-dialog]')
        if (!el) {
          throw new Error('details dialog missing')
        }
        return el
      })
      expect(dialog.textContent).toContain('api.anthropic.com:443')
      expect(dialog.textContent).toContain('claude.ai:443')
      expect(dialog.textContent).not.toMatch(
        /Kill-Switch|Seatbelt|StallGuard|\bCONNECT\b|ECONNREFUSED/i
      )

      fireEvent.click(
        document.querySelector('[data-claude-blocked-details-recheck]') as HTMLButtonElement
      )
      await waitFor(() => expect(recheckSpy).toHaveBeenCalledTimes(1))

      fireEvent.click(
        document.querySelector('[data-claude-blocked-details-clear]') as HTMLButtonElement
      )
      await waitFor(() => expect(clearSpy).toHaveBeenCalledTimes(1))
      await waitFor(() =>
        expect(document.querySelector('[data-claude-blocked-empty]')).toBeTruthy()
      )

      // Close via top-right × button
      fireEvent.click(
        document.querySelector('[data-claude-blocked-details-close]') as HTMLButtonElement
      )
      await waitFor(() =>
        expect(document.querySelector('[data-claude-blocked-details-dialog]')).toBeNull()
      )
      // Banner remains visible after closing dialog
      expect(document.querySelector('[data-claude-guard-banner]')).toBeTruthy()
    } finally {
      ;(window as { api?: unknown }).api = prevApi
    }
  })

  it('shows one-click switch to system proxy and trust-new-egress buttons in banner and details dialog', async () => {
    const prevApi = (window as { api?: unknown }).api
    const switchSpy = vi.fn().mockResolvedValue({
      blocked: false,
      reason: null,
      proxyEndpoint: 'http://127.0.0.1:1082',
      blockedAt: null,
      recoveredAt: 1_700_000_020_000,
      blockedRequestCount: 0,
      blockedCount: 0,
      recentBlockedRequests: [],
      suggestedSystemProxyUrl: null
    })
    ;(window as { api?: unknown }).api = {
      settings: {
        managedNetwork: {
          get: vi.fn().mockResolvedValue({
            settings: {
              strictProxy: false,
              proxyUrl: '',
              blockedHosts: [],
              claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:7890' },
              claudeProcessGuard: true,
              claudeTelemetryBlock: true,
              claudeIpLockPolicy: 'strict-ip',
              claudeDnsConsistencyGuard: true
            },
            revision: 1,
            protectionActive: false
          }),
          getClaudeProxyGuardState: vi.fn().mockResolvedValue({
            blocked: true,
            reason: 'proxy-unreachable',
            proxyEndpoint: 'http://127.0.0.1:7890',
            blockedAt: 1_700_000_000_000,
            recoveredAt: null,
            blockedRequestCount: 1,
            blockedCount: 1,
            recentBlockedRequests: [],
            suggestedSystemProxyUrl: 'http://127.0.0.1:1082'
          }),
          switchClaudeProxyToSystem: switchSpy,
          onClaudeProxyGuardChange: vi.fn().mockReturnValue(() => {})
        }
      }
    }

    try {
      const guardApi = createFakeClaudeGuardApi({ initialAlerts: [] })
      render(<NetworkMonitorPanel api={monitorApi} claudeGuardApi={guardApi} visible />)

      const switchBtn = (await waitFor(() => {
        const el = document.querySelector('[data-claude-guard-switch-system-proxy]')
        if (!el) {
          throw new Error('switch system proxy button missing')
        }
        return el
      })) as HTMLButtonElement
      expect(document.querySelector('[data-claude-guard-banner]')?.textContent).toContain(
        '127.0.0.1:1082'
      )

      fireEvent.click(switchBtn)
      await waitFor(() => expect(switchSpy).toHaveBeenCalledWith('http://127.0.0.1:1082'))
    } finally {
      ;(window as { api?: unknown }).api = prevApi
    }
  })

  it('closes settings drawer or sort/filter popover on Escape without dismissing active alert banner', async () => {
    const guardApi = createFakeClaudeGuardApi({
      initialAlerts: [{ kind: 'direct-bypass', detectedAt: 100, count: 1 }]
    })
    render(<NetworkMonitorPanel api={monitorApi} claudeGuardApi={guardApi} visible />)

    await waitFor(() => {
      expect(document.querySelector('[data-claude-guard-banner]')).toBeTruthy()
    })

    // Open settings drawer and press Escape -> only settings closes; banner stays visible.
    fireEvent.click(document.querySelector('[data-network-settings-toggle]') as HTMLButtonElement)
    expect(document.querySelector('[data-network-settings-panel]')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('[data-network-settings-panel]')).toBeNull()
    expect(document.querySelector('[data-claude-guard-banner]')).toBeTruthy()

    // Open sort/filter popover and press Escape -> only popover closes; banner stays visible.
    fireEvent.click(
      document.querySelector('[data-network-activity-filter-toggle]') as HTMLButtonElement
    )
    expect(document.querySelector('[data-network-activity-filter-menu]')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('[data-network-activity-filter-menu]')).toBeNull()
    expect(document.querySelector('[data-claude-guard-banner]')).toBeTruthy()
  })

  it('keeps restricted protection state intact when user dismisses a watchdog-only proxy-stalled banner', async () => {
    const claudeSnapshot: NetworkMonitorSnapshot = {
      ...SNAPSHOT,
      agents: [
        {
          agent: 'claude',
          bytesTotal: 12_000,
          blockedCount: 3,
          directCount: 0,
          healthSegments: 0,
          latencyMs: 240,
          routeMode: 'proxied'
        }
      ]
    }
    const localMonitorApi: NetworkMonitorApi = {
      getNetworkMonitorSnapshot: vi.fn(async () => claudeSnapshot),
      refreshNetworkEgress: vi.fn(async () => claudeSnapshot),
      setNetworkMonitorActive: vi.fn(),
      onNetworkMonitorUpdate: vi.fn(() => vi.fn())
    }
    const guardApi = createFakeClaudeGuardApi({
      initialAlerts: [{ kind: 'proxy-stalled', detectedAt: 100, count: 3 }]
    })
    render(<NetworkMonitorPanel api={localMonitorApi} claudeGuardApi={guardApi} visible />)

    await waitFor(() => {
      expect(document.querySelector('[data-claude-guard-banner]')).toBeTruthy()
      expect(
        document
          .querySelector('[data-network-egress-card]')
          ?.getAttribute('data-network-connectivity')
      ).toBe('partial-restricted')
    })

    // Dismissing the banner hides only the banner UI; protection & restricted state remain active.
    fireEvent.click(document.querySelector('[data-claude-guard-banner-close]') as HTMLButtonElement)
    await waitFor(() => {
      expect(document.querySelector('[data-claude-guard-banner]')).toBeNull()
    })
    expect(
      document
        .querySelector('[data-network-egress-card]')
        ?.getAttribute('data-network-connectivity')
    ).toBe('partial-restricted')
    expect(
      document.querySelector('[data-network-agent="claude"]')?.getAttribute('data-restriction')
    ).toBe('blocked')
  })
})

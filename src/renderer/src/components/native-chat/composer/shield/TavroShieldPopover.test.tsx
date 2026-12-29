// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SHIELD_SETTINGS,
  type ShieldApi as SharedShieldApi
} from '../../../../../../shared/security/shield-types'
import { TavroShieldChip } from './TavroShieldChip'
import { TavroShieldPopover } from './TavroShieldPopover'
import { useTavroShieldPanel } from './use-tavro-shield-panel'
import { useAppStore } from '@/store/index'
import type { ShieldSnapshot, TavroShieldApi } from './shield-panel-types'
import { buildRedactedDiagnosticReport, SHIELD_STALE_THRESHOLD_MS } from './shield-panel-view-model'

const NOW = Date.UTC(2026, 11, 29, 12)

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

function createMockSnapshot(overrides: Partial<ShieldSnapshot> = {}): ShieldSnapshot {
  return {
    engine: 'claude',
    account: {
      id: 'acc-1',
      label: 'work@example.com',
      boundNodeId: 'node-us',
      trustedExit: {
        ip: '203.0.113.42',
        country: 'US',
        region: 'California',
        asn: 'AS15169',
        org: 'Google LLC',
        ispKind: 'datacenter'
      }
    },
    settings: {
      tier: 'standard',
      killSwitchEnabled: true,
      driftGuardEnabled: true,
      privacySanitizeEnabled: true
    },
    exit: {
      ip: '203.0.113.42',
      country: 'US',
      region: 'California',
      asn: 'AS15169',
      org: 'Google LLC',
      ispKind: 'datacenter'
    },
    trustedExit: {
      ip: '203.0.113.42',
      country: 'US',
      region: 'California',
      asn: 'AS15169',
      org: 'Google LLC',
      ispKind: 'datacenter'
    },
    driftDetected: false,
    proxyConnected: true,
    lastProbedAt: NOW,
    checks: [
      { id: 'seatbelt', status: 'ok' },
      { id: 'killSwitch', status: 'ok' },
      { id: 'dns', status: 'ok' },
      { id: 'ipv6', status: 'ok' }
    ],
    nodes: [
      {
        id: 'node-us',
        label: 'US West Node',
        protocol: 'socks5',
        host: '127.0.0.1',
        port: 1080,
        regionNote: 'US-West',
        timezone: 'America/Los_Angeles'
      }
    ],
    ...overrides
  }
}

function installMockShieldApi(initial: ShieldSnapshot): TavroShieldApi {
  let state = initial
  const api: TavroShieldApi = {
    getShieldSnapshot: vi.fn(async () => state),
    updateShieldSettings: vi.fn(async (patch) => {
      state = {
        ...state,
        settings: { ...state.settings, ...patch }
      }
      return state
    }),
    upsertShieldNode: vi.fn(async (node) => {
      const id = node.id ?? 'node-new'
      const nextNode = { ...node, id }
      const exists = state.nodes.some((n) => n.id === id)
      state = {
        ...state,
        nodes: exists
          ? state.nodes.map((n) => (n.id === id ? { ...n, ...nextNode } : n))
          : [...state.nodes, nextNode]
      }
      return state
    }),
    deleteShieldNode: vi.fn(async (nodeId) => {
      state = {
        ...state,
        nodes: state.nodes.filter((n) => n.id !== nodeId),
        account:
          state.account.boundNodeId === nodeId
            ? { ...state.account, boundNodeId: null }
            : state.account
      }
      return state
    }),
    testShieldNode: vi.fn(async (nodeId) => ({
      nodeId,
      ok: true,
      latencyMs: 28
    })),
    bindShieldAccount: vi.fn(async ({ proxyNodeId }) => {
      state = {
        ...state,
        account: { ...state.account, boundNodeId: proxyNodeId }
      }
      return state
    }),
    clearShieldTrustedExit: vi.fn(async () => {
      state = {
        ...state,
        trustedExit: state.exit,
        driftDetected: false,
        account: { ...state.account, trustedExit: state.exit }
      }
      return state
    }),
    probeShieldHealth: vi.fn(async () => {
      state = {
        ...state,
        lastProbedAt: NOW
      }
      return state
    }),
    exportRedactedShieldReport: vi.fn(async () => buildRedactedDiagnosticReport(state))
  }
  ;(window as unknown as { api?: { shield?: TavroShieldApi } }).api = { shield: api }
  return api
}

beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }))

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  delete (window as unknown as { api?: unknown }).api
  useAppStore.getState().setRightSidebarOpen(false)
  vi.restoreAllMocks()
})

function ShieldPanelHarness({
  agent,
  withChip = false,
  onClose
}: {
  agent: string
  withChip?: boolean
  onClose?: () => void
}): React.JSX.Element {
  const engine = (agent === 'dsh' ? 'deepseek' : agent === 'agy' ? 'antigravity' : agent) as never
  const panel = useTavroShieldPanel(engine, true)
  return (
    <>
      {withChip ? <TavroShieldChip agent={agent} panel={panel} /> : null}
      <TavroShieldPopover panel={panel} onClose={onClose} />
    </>
  )
}

describe('TavroShieldChip, TavroShieldGuide & TavroShieldPopover', () => {
  it.each([
    ['claude', 'claude'],
    ['codex', 'codex'],
    ['antigravity', 'antigravity'],
    ['deepseek', 'deepseek'],
    ['dsh', 'deepseek'],
    ['agy', 'antigravity'],
    ['grok', 'grok']
  ])('renders green Protected shield chip for %s engine (%s)', async (agent, expectedEngine) => {
    installMockShieldApi(createMockSnapshot({ engine: expectedEngine as ShieldSnapshot['engine'] }))
    render(<TavroShieldChip agent={agent} />)

    const chip = await screen.findByTestId('tavro-shield-chip')
    expect(chip.dataset.shieldEngine).toBe(expectedEngine)
    await waitFor(() => expect(chip.dataset.shieldTone).toBe('protected'))
    expect(chip.textContent).toContain('Protected')
  })

  it('does not render shield chip for non-target engines', () => {
    render(<TavroShieldChip agent="opencode" />)
    expect(screen.queryByTestId('tavro-shield-chip')).toBeNull()
  })

  it('renders TavroShieldGuide without mode cards, with top-right close button, and persists toggle switch', async () => {
    const api = installMockShieldApi(
      createMockSnapshot({
        nodes: [],
        exit: null,
        trustedExit: null,
        lastProbedAt: null,
        account: { id: 'default', label: 'Default', boundNodeId: null, trustedExit: null }
      })
    )
    render(<TavroShieldChip agent="claude" />)
    const chip = await screen.findByTestId('tavro-shield-chip')
    await waitFor(() => expect(chip.dataset.shieldTone).toBe('protected'))

    fireEvent.click(chip)
    const guide = await screen.findByTestId('tavro-shield-guide')
    expect(guide.textContent).not.toContain('Transparent watch')
    expect(guide.textContent).not.toContain('Full isolation')
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.getByTestId('shield-guide-close-btn')).toBeTruthy()
    expect(screen.getByTestId('shield-guide-status').textContent).toContain('Protected')

    // Toggle protection off and back on
    fireEvent.click(screen.getByTestId('shield-guide-toggle'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenCalledWith({ tier: 'off', engine: 'claude' })
    )
    await waitFor(() => expect(chip.dataset.shieldTone).toBe('off'))

    fireEvent.click(screen.getByTestId('shield-guide-toggle'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenLastCalledWith({
        tier: 'standard',
        engine: 'claude'
      })
    )
    await waitFor(() => expect(chip.dataset.shieldTone).toBe('protected'))

    // Close via top-right × button
    fireEvent.click(screen.getByTestId('shield-guide-close-btn'))
    await waitFor(() => expect(screen.queryByTestId('tavro-shield-guide')).toBeNull())
  })

  it('shows exit health, dims stale (>30m) probes, and handles exit drift re-trust', async () => {
    const staleTimestamp = NOW - SHIELD_STALE_THRESHOLD_MS - 60_000
    const api = installMockShieldApi(
      createMockSnapshot({
        lastProbedAt: staleTimestamp,
        driftDetected: true,
        trustedExit: {
          ip: '198.51.100.10',
          country: 'JP',
          asn: 'AS2516',
          org: 'KDDI',
          ispKind: 'residential'
        }
      })
    )

    render(<ShieldPanelHarness agent="codex" withChip />)
    const chip = await screen.findByTestId('tavro-shield-chip')
    expect(chip.dataset.shieldTone).toBe('blocked')
    fireEvent.click(chip)
    await screen.findByTestId('tavro-shield-guide')
    expect(useAppStore.getState().rightSidebarOpen).toBe(false)
    fireEvent.click(screen.getByTestId('shield-guide-open-network-btn'))
    expect(useAppStore.getState().rightSidebarOpen).toBe(true)

    expect(screen.getByTestId('shield-isp-badge').textContent).toBe('Datacenter IP')
    expect(screen.getByTestId('shield-exit-summary').className).toContain('opacity-65')
    expect(screen.getByTestId('shield-stale-hint')).toBeTruthy()
    expect(screen.getByTestId('shield-check-seatbelt').dataset.status).toBe('ok')
    expect(screen.getByTestId('shield-check-killSwitch').dataset.status).toBe('ok')
    expect(screen.getByTestId('shield-check-dns').dataset.status).toBe('ok')
    expect(screen.getByTestId('shield-check-ipv6').dataset.status).toBe('ok')

    const driftBanner = screen.getByTestId('shield-drift-banner')
    expect(driftBanner.textContent).toContain('JP (AS2516)')
    expect(driftBanner.textContent).toContain('US (AS15169)')

    fireEvent.click(screen.getByTestId('shield-trust-new-exit-btn'))
    await waitFor(() => {
      expect(api.clearShieldTrustedExit).toHaveBeenCalledWith({
        engine: 'codex',
        accountId: 'acc-1'
      })
      expect(api.probeShieldHealth).toHaveBeenCalled()
    })
  })

  it('supports master toggle, switches, node CRUD + test, account binding, and redacted diagnostic copy', async () => {
    const api = installMockShieldApi(createMockSnapshot({ engine: 'antigravity' }))
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })

    const onClose = vi.fn()
    render(<ShieldPanelHarness agent="antigravity" withChip onClose={onClose} />)
    expect(screen.queryByRole('radiogroup')).toBeNull()

    // Master toggle off then back on
    fireEvent.click(screen.getByTestId('shield-master-toggle'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenCalledWith({
        tier: 'off',
        engine: 'antigravity'
      })
    )
    fireEvent.click(screen.getByTestId('shield-master-toggle'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenLastCalledWith({
        tier: 'standard',
        engine: 'antigravity'
      })
    )

    // Toggle detail switches
    fireEvent.click(screen.getByTestId('shield-switch-killswitch'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenCalledWith({
        killSwitchEnabled: false,
        engine: 'antigravity'
      })
    )
    fireEvent.click(screen.getByTestId('shield-switch-driftguard'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenCalledWith({
        driftGuardEnabled: false,
        engine: 'antigravity'
      })
    )
    fireEvent.click(screen.getByTestId('shield-switch-privacy'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenCalledWith({
        privacySanitizeEnabled: false,
        engine: 'antigravity'
      })
    )

    // Account node binding
    fireEvent.change(screen.getByTestId('shield-account-node-select'), { target: { value: '' } })
    await waitFor(() =>
      expect(api.bindShieldAccount).toHaveBeenCalledWith({
        engine: 'antigravity',
        accountId: 'acc-1',
        proxyNodeId: null
      })
    )

    // Node manager: expand, test, add, delete
    fireEvent.click(screen.getByTestId('shield-toggle-node-manager'))
    await screen.findByTestId('shield-node-manager')
    fireEvent.click(screen.getByTestId('shield-node-test-node-us'))
    await waitFor(() => expect(api.testShieldNode).toHaveBeenCalledWith('node-us'))

    fireEvent.click(screen.getByTestId('shield-node-add-btn'))
    fireEvent.change(screen.getByLabelText('Host'), { target: { value: '10.0.0.2' } })
    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '8080' } })
    fireEvent.click(screen.getByTestId('shield-node-save-btn'))
    await waitFor(() =>
      expect(api.upsertShieldNode).toHaveBeenCalledWith(
        expect.objectContaining({
          host: '10.0.0.2',
          port: 8080,
          protocol: 'socks5'
        })
      )
    )

    fireEvent.click(screen.getByTestId('shield-node-delete-node-us'))
    await waitFor(() => expect(api.deleteShieldNode).toHaveBeenCalledWith('node-us'))

    // Redacted diagnostic copy & header close button
    fireEvent.click(screen.getByTestId('shield-copy-report-btn'))
    await waitFor(() => expect(api.exportRedactedShieldReport).toHaveBeenCalled())
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('203.0.*.*'))
    expect(writeText).toHaveBeenCalledWith(expect.not.stringContaining('203.0.113.42'))

    fireEvent.click(screen.getByTestId('shield-popover-close-btn'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('degrades gracefully without window.api.shield and defaults to protected when no proxy is configured', async () => {
    delete (window as unknown as { api?: unknown }).api
    render(<ShieldPanelHarness agent="deepseek" withChip />)

    const chip = await screen.findByTestId('tavro-shield-chip')
    expect(chip.dataset.shieldEngine).toBe('deepseek')
    expect(chip.dataset.shieldTone).toBe('protected')

    fireEvent.click(screen.getByTestId('shield-master-toggle'))
    await waitFor(() =>
      expect(screen.getByTestId('tavro-shield-chip').dataset.shieldTone).toBe('off')
    )

    fireEvent.click(screen.getByTestId('shield-master-toggle'))
    await waitFor(() =>
      expect(screen.getByTestId('tavro-shield-chip').dataset.shieldTone).toBe('protected')
    )
  })

  it('adapts shared backend ShieldApi default-on snapshot without proxy nodes as protected', async () => {
    const sharedSnapshot = {
      settings: { ...DEFAULT_SHIELD_SETTINGS },
      health: null
    }
    const api: SharedShieldApi = {
      getShieldSnapshot: vi.fn(async () => sharedSnapshot),
      updateShieldSettings: vi.fn(async () => sharedSnapshot),
      upsertShieldNode: vi.fn(async () => sharedSnapshot),
      deleteShieldNode: vi.fn(async () => sharedSnapshot),
      testShieldNode: vi.fn(async () => ({ ok: true, nodeId: 'n1', latencyMs: 12 })),
      bindShieldAccount: vi.fn(async () => sharedSnapshot),
      clearShieldTrustedExit: vi.fn(async () => sharedSnapshot),
      autoConfigureShieldProxy: vi.fn(async () => ({
        ok: true,
        snapshot: sharedSnapshot,
        message: 'ok'
      })),
      probeShieldHealth: vi.fn(async () => ({
        probedAt: NOW,
        staleAfterMs: SHIELD_STALE_THRESHOLD_MS,
        dnsLeak: false,
        ipv6Leak: false,
        seatbeltAvailable: true,
        killSwitchReady: false,
        driftDetected: false
      })),
      exportRedactedShieldReport: vi.fn(async () => ({
        generatedAt: new Date(NOW).toISOString(),
        markdown: '# ok',
        summary: {
          enabled: true,
          isolationTier: 'seatbelt-standard' as const,
          nodeCount: 0,
          bindingCount: 0,
          seatbeltAvailable: true,
          blockedCount: 0
        }
      })),
      onShieldSnapshotChange: vi.fn(() => () => {})
    }
    ;(window as unknown as { api?: unknown }).api = { shield: api }

    render(<ShieldPanelHarness agent="claude" withChip />)
    const chip = await screen.findByTestId('tavro-shield-chip')
    await waitFor(() => expect(chip.dataset.shieldTone).toBe('protected'))
    expect(screen.queryByTestId('shield-blocked-reason-card')).toBeNull()
  })
})

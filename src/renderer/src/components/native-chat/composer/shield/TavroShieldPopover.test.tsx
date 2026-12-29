// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ShieldApi as SharedShieldApi,
  ShieldVmSetupProgress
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
  resetRightSidebar()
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

function resetRightSidebar(): void {
  useAppStore.getState().setRightSidebarOpen(false)
}

describe('TavroShieldChip & TavroShieldPopover', () => {
  it.each([
    ['claude', 'claude'],
    ['codex', 'codex'],
    ['antigravity', 'antigravity'],
    ['deepseek', 'deepseek'],
    ['dsh', 'deepseek'],
    ['agy', 'antigravity'],
    ['grok', 'grok']
  ])('renders shield chip for %s engine (%s)', async (agent, expectedEngine) => {
    installMockShieldApi(createMockSnapshot({ engine: expectedEngine as ShieldSnapshot['engine'] }))
    render(<TavroShieldChip agent={agent} />)

    const chip = await screen.findByTestId('tavro-shield-chip')
    expect(chip.dataset.shieldEngine).toBe(expectedEngine)
    await waitFor(() => expect(chip.dataset.shieldTone).toBe('protected'))
  })

  it('does not render shield chip for non-target engines', () => {
    render(<TavroShieldChip agent="opencode" />)
    expect(screen.queryByTestId('tavro-shield-chip')).toBeNull()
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
    fireEvent.click(screen.getByTestId('shield-guide-open-network'))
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

  it('supports tier switching, switches, node CRUD + test, account binding, and redacted diagnostic copy', async () => {
    const api = installMockShieldApi(createMockSnapshot({ engine: 'antigravity' }))
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })

    render(<ShieldPanelHarness agent="antigravity" withChip />)
    fireEvent.click(await screen.findByTestId('tavro-shield-chip'))
    await screen.findByTestId('tavro-shield-guide')
    expect(useAppStore.getState().rightSidebarOpen).toBe(false)

    // Tier switching with mode description
    fireEvent.click(screen.getByTestId('shield-tier-container'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenCalledWith({
        tier: 'container',
        engine: 'antigravity'
      })
    )
    expect((await screen.findByTestId('shield-mode-description')).textContent).toContain(
      'separate environment'
    )

    // Toggle switches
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

    // Redacted diagnostic copy
    fireEvent.click(screen.getByTestId('shield-copy-report-btn'))
    await waitFor(() => expect(api.exportRedactedShieldReport).toHaveBeenCalled())
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('203.0.*.*'))
    expect(writeText).toHaveBeenCalledWith(expect.not.stringContaining('203.0.113.42'))
  })

  it('degrades gracefully without window.api.shield without throwing', async () => {
    delete (window as unknown as { api?: unknown }).api
    render(<ShieldPanelHarness agent="deepseek" withChip />)

    const chip = await screen.findByTestId('tavro-shield-chip')
    expect(chip.dataset.shieldEngine).toBe('deepseek')
    expect(chip.dataset.shieldTone).toBe('stale')

    // Local fallback interactions should work without errors
    fireEvent.click(screen.getByTestId('shield-tier-off'))
    await waitFor(() =>
      expect(screen.getByTestId('tavro-shield-chip').dataset.shieldTone).toBe('off')
    )

    fireEvent.click(screen.getByTestId('shield-tier-standard'))
    fireEvent.click(screen.getByTestId('shield-refresh-btn'))
    await waitFor(() =>
      expect(screen.getByTestId('tavro-shield-chip').dataset.shieldTone).toBe('protected')
    )
  })

  it('adapts shared backend ShieldApi snapshot and renders vmRuntime ready/missing states', async () => {
    const sharedSnapshot = {
      settings: {
        enabled: true,
        isolationTier: 'vm-isolation' as const,
        killSwitchEnabled: true,
        blockOnExitDrift: true,
        scrubEnvironment: true,
        blockPersonalPrivacyPaths: true,
        nodes: [],
        bindings: []
      },
      health: {
        vmRuntime: {
          available: true,
          identityHostname: 'dev-abc123',
          networkMode: 'transparent-tun' as const,
          backend: 'lima-vz' as const,
          version: '1.0.2',
          vmName: 'tavro-shield',
          state: 'running' as const,
          installHint: ''
        },
        probedAt: NOW,
        staleAfterMs: 30 * 60 * 1000,
        dnsLeak: false,
        ipv6Leak: false,
        seatbeltAvailable: true,
        killSwitchReady: true,
        driftDetected: false
      }
    }
    const missingSnapshot = {
      ...sharedSnapshot,
      health: {
        ...sharedSnapshot.health,
        vmRuntime: {
          available: false,
          backend: 'none' as const,
          version: null,
          vmName: null,
          state: 'missing' as const,
          installHint: 'brew install lima'
        }
      }
    }
    const getShieldSnapshot = vi.fn(async () => sharedSnapshot)
    let health: typeof sharedSnapshot.health | typeof missingSnapshot.health = sharedSnapshot.health
    const probeShieldHealth = vi.fn(async () => health)
    const autoConfigured = { ok: true, snapshot: sharedSnapshot, message: 'ok' }
    ;(window as unknown as { api?: unknown }).api = {
      shield: {
        getShieldSnapshot,
        updateShieldSettings: vi.fn(async () => sharedSnapshot),
        upsertShieldNode: vi.fn(async () => sharedSnapshot),
        deleteShieldNode: vi.fn(async () => sharedSnapshot),
        testShieldNode: vi.fn(async () => ({ ok: true, nodeId: 'n1', latencyMs: 12 })),
        bindShieldAccount: vi.fn(async () => sharedSnapshot),
        clearShieldTrustedExit: vi.fn(async () => sharedSnapshot),
        probeShieldVmRuntime: vi.fn(async () => health.vmRuntime),
        bootstrapShieldVm: vi.fn(async () => sharedSnapshot.health.vmRuntime),
        autoConfigureShieldProxy: vi.fn(async () => autoConfigured),
        launchShieldVmApp: vi.fn(async () => ({
          ok: true,
          vmRuntime: sharedSnapshot.health.vmRuntime,
          message: 'ok'
        })),
        probeShieldHealth,
        exportRedactedShieldReport: vi.fn(async () => ({
          generatedAt: new Date(NOW).toISOString(),
          markdown: '# ok',
          summary: {
            enabled: true,
            isolationTier: 'vm-isolation' as const,
            nodeCount: 0,
            bindingCount: 0,
            seatbeltAvailable: true,
            blockedCount: 0
          }
        }))
      }
    }

    render(<ShieldPanelHarness agent="claude" />)
    await screen.findByTestId('shield-vm-runtime-ready')
    expect(screen.getByTestId('shield-vm-runtime-ready').textContent).toContain(
      'All traffic via proxy · dev-abc123'
    )

    health = missingSnapshot.health
    fireEvent.click(screen.getByTestId('shield-refresh-btn'))
    await screen.findByTestId('shield-vm-runtime-missing')
    expect(screen.getByTestId('shield-vm-runtime-missing').textContent).toContain(
      'Start Docker or OrbStack'
    )
  })

  it('shows plain-language missing-proxy reason and auto-detects local proxy on click', async () => {
    const base = createMockSnapshot({
      engine: 'claude',
      nodes: [],
      proxyConnected: false,
      exit: null
    })
    const configured = createMockSnapshot({
      engine: 'claude',
      proxyConnected: true
    })
    const api = installMockShieldApi(base)
    api.autoConfigureShieldProxy = vi.fn(async () => ({
      ok: true,
      snapshot: configured,
      message: '已自动识别并配置本机代理 (127.0.0.1:7890)'
    }))

    render(<ShieldPanelHarness agent="claude" withChip />)
    const chip = await screen.findByTestId('tavro-shield-chip')
    expect(chip.dataset.shieldTone).toBe('blocked')
    await screen.findByTestId('shield-blocked-reason-card')
    expect(screen.getByTestId('shield-blocked-reason-text').textContent).toContain(
      'No proxy route configured yet'
    )

    fireEvent.click(screen.getByTestId('shield-auto-detect-proxy-btn'))
    await waitFor(() => expect(api.autoConfigureShieldProxy).toHaveBeenCalled())
    await waitFor(() =>
      expect(screen.getByTestId('tavro-shield-chip').dataset.shieldTone).toBe('protected')
    )
    expect(screen.queryByTestId('shield-blocked-reason-card')).toBeNull()
  })

  it('auto-triggers local proxy detection when switching from Off to Standard with zero nodes', async () => {
    const offNoNodes = createMockSnapshot({
      engine: 'codex',
      settings: {
        tier: 'off',
        killSwitchEnabled: true,
        driftGuardEnabled: true,
        privacySanitizeEnabled: true
      },
      nodes: [],
      proxyConnected: false,
      exit: null
    })
    const configured = createMockSnapshot({
      engine: 'codex',
      proxyConnected: true
    })
    const api = installMockShieldApi(offNoNodes)
    api.autoConfigureShieldProxy = vi.fn(async () => ({
      ok: true,
      snapshot: configured
    }))

    render(<ShieldPanelHarness agent="codex" withChip />)
    await waitFor(() =>
      expect(screen.getByTestId('tavro-shield-chip').dataset.shieldTone).toBe('off')
    )
    fireEvent.click(screen.getByTestId('shield-tier-standard'))
    await waitFor(() => expect(api.autoConfigureShieldProxy).toHaveBeenCalled())
    await waitFor(() =>
      expect(screen.getByTestId('tavro-shield-chip').dataset.shieldTone).toBe('protected')
    )
  })

  it('shows Start Docker and Use Standard protection buttons when full isolation has Docker stopped', async () => {
    const vmStopped = createMockSnapshot({
      engine: 'claude',
      settings: {
        tier: 'container',
        killSwitchEnabled: true,
        driftGuardEnabled: true,
        privacySanitizeEnabled: true
      },
      vmRuntime: {
        available: false,
        backend: 'container',
        version: null,
        vmName: null,
        state: 'stopped',
        installHint: '启动 Docker Desktop',
        installedAppName: 'Docker'
      }
    })
    const api = installMockShieldApi(vmStopped)
    api.launchShieldVmApp = vi.fn(async () => ({
      ok: true,
      appName: 'Docker' as const,
      vmRuntime: vmStopped.vmRuntime!,
      message: '正在启动 Docker，请稍候…'
    }))

    render(<ShieldPanelHarness agent="claude" />)
    await screen.findByTestId('shield-launch-vm-btn')

    expect(screen.getByTestId('shield-blocked-reason-text').textContent).toContain(
      'Local virtual environment is not running'
    )
    const launchBtn = screen.getByTestId('shield-launch-vm-btn')
    expect(launchBtn.textContent).toContain('Start Docker')
    expect(screen.getByTestId('shield-fallback-standard-btn').textContent).toContain(
      'Use Standard protection'
    )

    fireEvent.click(launchBtn)
    await waitFor(() => expect(api.launchShieldVmApp).toHaveBeenCalled())

    fireEvent.click(screen.getByTestId('shield-fallback-standard-btn'))
    await waitFor(() =>
      expect(api.updateShieldSettings).toHaveBeenCalledWith({
        tier: 'standard',
        engine: 'claude'
      })
    )
  })

  it('shows neutral gray check dots when health has not been probed yet', async () => {
    const sharedApi: SharedShieldApi = {
      probeShieldVmRuntime: vi.fn(),
      bootstrapShieldVm: vi.fn(),
      autoConfigureShieldProxy: vi.fn(),
      launchShieldVmApp: vi.fn(),
      setupShieldVmIsolation: vi.fn(),
      getShieldVmSetupProgress: vi.fn(),
      openShieldVmInstallPage: vi.fn(async () => ({
        ok: true,
        url: 'https://orbstack.dev/download'
      })),
      getShieldSnapshot: vi.fn(async () => ({
        settings: {
          enabled: true,
          isolationTier: 'seatbelt-standard' as const,
          killSwitchEnabled: true,
          blockOnExitDrift: true,
          scrubEnvironment: true,
          blockPersonalPrivacyPaths: true,
          autoStopVmOnClose: true,
          nodes: [
            {
              id: 'local-7890',
              name: '本机代理 (127.0.0.1:7890)',
              protocol: 'socks5' as const,
              host: '127.0.0.1',
              port: 7890
            }
          ],
          bindings: []
        },
        health: null
      })),
      updateShieldSettings: vi.fn(),
      upsertShieldNode: vi.fn(),
      deleteShieldNode: vi.fn(),
      testShieldNode: vi.fn(),
      bindShieldAccount: vi.fn(),
      clearShieldTrustedExit: vi.fn(),
      probeShieldHealth: vi.fn(),
      exportRedactedShieldReport: vi.fn(),
      reclaimShieldVmMemory: vi.fn()
    }
    ;(window as unknown as { api?: { shield?: SharedShieldApi } }).api = { shield: sharedApi }

    render(<ShieldPanelHarness agent="claude" />)

    expect(screen.getByTestId('shield-check-seatbelt').dataset.status).toBe('off')
    expect(screen.getByTestId('shield-check-killSwitch').dataset.status).toBe('off')
    expect(screen.getByTestId('shield-check-dns').dataset.status).toBe('off')
    expect(screen.getByTestId('shield-check-ipv6').dataset.status).toBe('off')
  })

  it('shows Download OrbStack CTA when neither OrbStack nor Docker is installed', async () => {
    const vmMissing = createMockSnapshot({
      engine: 'claude',
      settings: {
        tier: 'container',
        killSwitchEnabled: true,
        driftGuardEnabled: true,
        privacySanitizeEnabled: true
      },
      vmRuntime: {
        available: false,
        backend: 'none',
        version: null,
        vmName: null,
        state: 'missing',
        installHint: 'brew install lima docker'
      }
    })
    const api = installMockShieldApi(vmMissing)
    api.openShieldVmInstallPage = vi.fn(async () => ({
      ok: true,
      url: 'https://orbstack.dev/download'
    }))

    render(<ShieldPanelHarness agent="claude" />)
    const installBtn = await screen.findByTestId('shield-install-vm-btn')
    expect(screen.queryByTestId('shield-launch-vm-btn')).toBeNull()
    expect(installBtn.textContent).toContain('Download OrbStack (Recommended)')

    fireEvent.click(installBtn)
    await waitFor(() => expect(api.openShieldVmInstallPage).toHaveBeenCalledTimes(1))
  })

  it('shows multi-step setup progress and restores retry button on failure without disappearing', async () => {
    const vmStopped = createMockSnapshot({
      engine: 'claude',
      settings: {
        tier: 'container',
        killSwitchEnabled: true,
        driftGuardEnabled: true,
        privacySanitizeEnabled: true
      },
      vmRuntime: {
        available: false,
        backend: 'orbstack',
        version: null,
        vmName: 'orbstack',
        state: 'stopped',
        installHint: '启动 OrbStack',
        installedAppName: 'OrbStack'
      }
    })
    const api = installMockShieldApi(vmStopped)
    let resolveSetup!: (value: ShieldVmSetupProgress) => void
    let setupStarted = false
    api.setupShieldVmIsolation = vi.fn(() => {
      setupStarted = true
      return new Promise<ShieldVmSetupProgress>((resolve) => {
        resolveSetup = resolve
      })
    })
    api.getShieldVmSetupProgress = vi.fn(async () =>
      setupStarted
        ? {
            runId: 'run-1',
            active: true,
            step: 'waiting-ready' as const,
            stepIndex: 2 as const,
            totalSteps: 3 as const,
            appName: 'OrbStack' as const,
            message: '正在等待虚拟环境就绪…',
            updatedAt: NOW
          }
        : null
    )

    render(<ShieldPanelHarness agent="claude" />)

    fireEvent.click(await screen.findByTestId('shield-launch-vm-btn'))
    await screen.findByTestId('shield-vm-setup-progress')
    expect(screen.getByTestId('shield-vm-setup-progress').textContent).toContain('1/3')

    resolveSetup({
      runId: 'run-1',
      active: false,
      step: 'failed',
      stepIndex: 2,
      totalSteps: 3,
      appName: 'OrbStack',
      message: '等待 OrbStack 启动超时，请确认软件已正常运行后点击重试。',
      error: '等待 OrbStack 启动超时，请确认软件已正常运行后点击重试。',
      updatedAt: NOW
    })

    await screen.findByTestId('shield-vm-setup-error')
    expect(screen.getByTestId('shield-vm-setup-error').textContent).toContain('超时')
    const retryBtn = await screen.findByTestId('shield-launch-vm-btn')
    expect(retryBtn.textContent).toContain('Retry setup')
  })

  it('refreshes vmRuntime on popover open, focus, visibilitychange, and cleans up polling on unmount', async () => {
    const vmMissing = createMockSnapshot({
      engine: 'claude',
      settings: {
        tier: 'container',
        killSwitchEnabled: true,
        driftGuardEnabled: true,
        privacySanitizeEnabled: true
      },
      vmRuntime: {
        available: false,
        backend: 'none',
        version: null,
        vmName: null,
        state: 'missing',
        installHint: '请先安装 OrbStack 或 Docker'
      }
    })
    const api = installMockShieldApi(vmMissing)
    const probeVm = vi.fn(async () => vmMissing.vmRuntime!)
    api.probeShieldVmRuntime = probeVm

    const { unmount } = render(<ShieldPanelHarness agent="claude" />)

    await waitFor(() => expect(probeVm).toHaveBeenCalledTimes(1))

    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(probeVm).toHaveBeenCalledTimes(2), { timeout: 1000 })

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible'
    })
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(probeVm).toHaveBeenCalledTimes(3), { timeout: 1000 })

    const callsBeforeUnmount = probeVm.mock.calls.length
    unmount()
    vi.useFakeTimers()
    fireEvent(window, new Event('focus'))
    await vi.advanceTimersByTimeAsync(300)
    expect(probeVm.mock.calls.length).toBe(callsBeforeUnmount)
  })
  it('closes the shield guide from the × button, outside click, Escape, and chip toggle with no leftover overlay', async () => {
    installMockShieldApi(createMockSnapshot({ engine: 'claude' }))
    render(
      <div>
        <button type="button" data-testid="outside-target">
          outside
        </button>
        <TavroShieldChip agent="claude" />
      </div>
    )
    const chip = await screen.findByTestId('tavro-shield-chip')

    fireEvent.click(chip)
    const closeBtn = await screen.findByTestId('shield-guide-close-btn')
    expect(closeBtn.getAttribute('aria-label')).toBe('Close')
    expect(closeBtn.getAttribute('title')).toBe('Close')
    fireEvent.click(closeBtn)
    await waitFor(() => expect(screen.queryByTestId('tavro-shield-guide')).toBeNull())

    fireEvent.click(chip)
    await screen.findByTestId('tavro-shield-guide')
    fireEvent.pointerDown(screen.getByTestId('outside-target'), { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(screen.getByTestId('outside-target'), { button: 0, pointerType: 'mouse' })
    fireEvent.click(screen.getByTestId('outside-target'))
    await waitFor(() => expect(screen.queryByTestId('tavro-shield-guide')).toBeNull())

    fireEvent.click(chip)
    await screen.findByTestId('tavro-shield-guide')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('tavro-shield-guide')).toBeNull())

    fireEvent.click(chip)
    await screen.findByTestId('tavro-shield-guide')
    fireEvent.click(chip)
    await waitFor(() => expect(screen.queryByTestId('tavro-shield-guide')).toBeNull())
    expect(chip.getAttribute('aria-expanded')).toBe('false')
  })

  it('renders the × close button on the full shield popover when onClose is provided', () => {
    installMockShieldApi(createMockSnapshot({ engine: 'claude' }))
    const onClose = vi.fn()
    render(<ShieldPanelHarness agent="claude" onClose={onClose} />)
    fireEvent.click(screen.getByTestId('shield-popover-close-btn'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows off mode and disable button in shield guide and syncs immediately when network panel disables isolation', async () => {
    const { notifyShieldSnapshotSync } = await import('./shield-snapshot-sync')
    installMockShieldApi(
      createMockSnapshot({
        engine: 'grok',
        settings: {
          tier: 'container',
          killSwitchEnabled: true,
          driftGuardEnabled: true,
          privacySanitizeEnabled: true
        }
      })
    )
    render(<TavroShieldChip agent="grok" />)

    const chip = await screen.findByTestId('tavro-shield-chip')
    expect(chip.dataset.shieldEngine).toBe('grok')
    expect(chip.dataset.shieldTier).toBe('container')
    expect(chip.className).toContain('text-status-success')

    fireEvent.click(chip)
    await screen.findByTestId('tavro-shield-guide')
    expect(screen.getByTestId('shield-guide-mode-off')).toBeTruthy()
    expect(screen.getByTestId('shield-guide-disable-btn')).toBeTruthy()

    // Close popover, then simulate right-side Network panel turning off full isolation.
    fireEvent.click(screen.getByTestId('shield-guide-close-btn'))
    await waitFor(() => expect(screen.queryByTestId('tavro-shield-guide')).toBeNull())

    notifyShieldSnapshotSync({
      settings: {
        enabled: false,
        isolationTier: 'off',
        killSwitchEnabled: false,
        blockOnExitDrift: false,
        scrubEnvironment: true,
        blockPersonalPrivacyPaths: true,
        autoStopVmOnClose: true,
        nodes: [],
        bindings: []
      },
      health: null
    })

    await waitFor(() => {
      expect(chip.dataset.shieldTier).toBe('off')
      expect(chip.dataset.shieldTone).toBe('off')
      expect(chip.className).not.toContain('text-status-success')
    })
  })
})

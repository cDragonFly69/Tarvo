// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import type {
  ShieldVmRuntimeStatus,
  ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'
import { notifyShieldSnapshotSync } from '../../../native-chat/composer/shield/shield-snapshot-sync'
import { NetworkMonitorPanel } from './NetworkMonitorPanel'

const SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: 'FlClash',
  egress: {
    ip: '91.245.92.38',
    countryName: '美国',
    countryCode: 'US',
    ipTypeLabel: '未知类型',
    grade: 'B'
  },
  totals: { blocked: 0, direct: 0 },
  agents: [],
  recentConnections: [],
  updatedAt: 1
}

function runtime(available: boolean): ShieldVmRuntimeStatus {
  return {
    available,
    backend: 'orbstack',
    version: '2',
    vmName: 'orbstack',
    state: 'running',
    installHint: '',
    installedAppName: 'OrbStack'
  }
}

function activeFrame(message: string, stepIndex: 1 | 2 | 3): ShieldVmSetupProgress {
  return {
    runId: 'run-1',
    active: true,
    step: stepIndex === 1 ? 'starting-vm' : 'configuring-isolation',
    stepIndex,
    totalSteps: 3,
    message,
    updatedAt: stepIndex
  }
}

function monitorApi(): NetworkMonitorApi {
  return {
    getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
    refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
    setNetworkMonitorActive: vi.fn(),
    onNetworkMonitorUpdate: vi.fn(() => vi.fn())
  }
}

afterEach(() => {
  cleanup()
  delete (window as { api?: unknown }).api
})

describe('NetworkMonitorPanel isolation setup hardening', () => {
  it('polls a restored in-progress setup instead of leaving the first frame stuck', async () => {
    let reads = 0
    const getShieldVmSetupProgress = vi.fn(async () => {
      reads += 1
      return reads === 1
        ? activeFrame('正在启动 OrbStack', 1)
        : activeFrame('正在更新隔离运行环境', 2)
    })
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        shield: {
          getShieldSnapshot: vi.fn(async () => ({
            settings: { enabled: true, isolationTier: 'vm-isolation' }
          })),
          updateShieldSettings: vi.fn(),
          probeShieldVmRuntime: vi.fn(async () => runtime(false)),
          setupShieldVmIsolation: vi.fn(),
          getShieldVmSetupProgress
        }
      }
    })
    render(<NetworkMonitorPanel api={monitorApi()} visible />)
    await screen.findByTestId('network-vm-progress')
    await waitFor(() => {
      expect(getShieldVmSetupProgress.mock.calls.length).toBeGreaterThan(1)
      expect(screen.getByTestId('network-vm-progress').textContent).toContain(
        '正在更新隔离运行环境'
      )
    })
  })

  it('clears the hint card when a snapshot says the environment is ready', async () => {
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        shield: {
          getShieldSnapshot: vi.fn(async () => ({
            settings: { enabled: true, isolationTier: 'vm-isolation' }
          })),
          updateShieldSettings: vi.fn(),
          probeShieldVmRuntime: vi.fn(async () => runtime(false)),
          setupShieldVmIsolation: vi.fn(),
          getShieldVmSetupProgress: vi.fn(async () => null)
        }
      }
    })
    render(<NetworkMonitorPanel api={monitorApi()} visible />)
    await screen.findByTestId('network-vm-setup-btn')
    act(() => {
      notifyShieldSnapshotSync({
        settings: {
          enabled: true,
          isolationTier: 'vm-isolation',
          killSwitchEnabled: true,
          blockOnExitDrift: true,
          scrubEnvironment: true,
          blockPersonalPrivacyPaths: true,
          autoStopVmOnClose: true,
          nodes: [],
          bindings: []
        },
        health: {
          vmRuntime: runtime(true),
          probedAt: 1,
          staleAfterMs: 30_000,
          dnsLeak: false,
          ipv6Leak: false,
          seatbeltAvailable: true,
          killSwitchReady: true,
          driftDetected: false
        }
      })
    })
    await waitFor(() => expect(screen.queryByTestId('network-vm-setup-btn')).toBeNull())
  })

  it('does not start setup when isolation is turned off while the probe is still running', async () => {
    let releaseProbe: (value: ShieldVmRuntimeStatus) => void = () => {}
    const probeGate = new Promise<ShieldVmRuntimeStatus>((resolve) => {
      releaseProbe = resolve
    })
    const probeShieldVmRuntime = vi.fn(() => probeGate)
    const setupShieldVmIsolation = vi.fn()
    let saved = { enabled: false, isolationTier: 'off' }
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        shield: {
          getShieldSnapshot: vi.fn(async () => ({ settings: { ...saved } })),
          updateShieldSettings: vi.fn(async (patch: Partial<typeof saved>) => {
            saved = { ...saved, ...patch }
            return { settings: { ...saved } }
          }),
          probeShieldVmRuntime,
          setupShieldVmIsolation,
          getShieldVmSetupProgress: vi.fn(async () => null)
        }
      }
    })
    render(<NetworkMonitorPanel api={monitorApi()} visible />)
    await screen.findAllByText('91.245.92.38')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(
      screen.getByRole('switch', { name: 'Full isolation (separate virtual environment)' })
    )
    await waitFor(() => expect(probeShieldVmRuntime).toHaveBeenCalled())
    const toggle = screen.getByRole('switch', {
      name: 'Full isolation (separate virtual environment)'
    })
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false))
    fireEvent.click(toggle)
    releaseProbe(runtime(false))
    await act(async () => {
      await probeGate
    })
    expect(setupShieldVmIsolation).not.toHaveBeenCalled()
  })
})

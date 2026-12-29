// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ShieldVmRuntimeStatus,
  ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'
import { TavroShieldChip } from './TavroShieldChip'
import type { ShieldSnapshot, TavroShieldApi } from './shield-panel-types'

const NOW = Date.UTC(2026, 11, 29, 12)

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback?: string) => fallback ?? _key
}))

function runtime(overrides: Partial<ShieldVmRuntimeStatus> = {}): ShieldVmRuntimeStatus {
  return {
    available: false,
    backend: 'orbstack',
    version: '2.2.5',
    vmName: 'orbstack',
    state: 'running',
    installHint: '',
    installedAppName: 'OrbStack',
    ...overrides
  }
}

function snapshot(
  tier: ShieldSnapshot['settings']['tier'],
  vm: ShieldVmRuntimeStatus
): ShieldSnapshot {
  return {
    engine: 'claude',
    account: { id: 'acc-1', label: 'work', boundNodeId: null, trustedExit: null },
    settings: {
      tier,
      killSwitchEnabled: true,
      driftGuardEnabled: true,
      privacySanitizeEnabled: true
    },
    exit: null,
    trustedExit: null,
    driftDetected: false,
    proxyConnected: true,
    lastProbedAt: NOW,
    checks: [],
    nodes: [],
    vmRuntime: vm
  }
}

function install(initial: ShieldSnapshot): TavroShieldApi {
  const state = { snapshot: initial }
  const api: TavroShieldApi = {
    getShieldSnapshot: vi.fn(async () => state.snapshot),
    updateShieldSettings: vi.fn(async (patch) => {
      const shared = patch as { tier?: ShieldSnapshot['settings']['tier']; isolationTier?: string }
      const tier =
        shared.tier ??
        (shared.isolationTier === 'vm-isolation'
          ? 'container'
          : shared.isolationTier === 'off'
            ? 'off'
            : state.snapshot.settings.tier)
      state.snapshot = { ...state.snapshot, settings: { ...state.snapshot.settings, tier } }
      return state.snapshot
    }),
    upsertShieldNode: vi.fn(async () => state.snapshot),
    deleteShieldNode: vi.fn(async () => state.snapshot),
    testShieldNode: vi.fn(async () => ({ nodeId: 'n', ok: true, latencyMs: 1 })),
    bindShieldAccount: vi.fn(async () => state.snapshot),
    clearShieldTrustedExit: vi.fn(async () => state.snapshot),
    probeShieldHealth: vi.fn(async () => state.snapshot),
    exportRedactedShieldReport: vi.fn(async () => 'report'),
    probeShieldVmRuntime: vi.fn(async () => state.snapshot.vmRuntime!),
    setupShieldVmIsolation: vi.fn(
      () =>
        new Promise<ShieldVmSetupProgress>(() => {
          // Leave the run pending so the step line stays on screen.
        })
    ),
    getShieldVmSetupProgress: vi.fn(async () => null),
    openShieldVmInstallPage: vi.fn(async () => ({ ok: true, url: 'https://orbstack.dev/download' }))
  }
  ;(window as unknown as { api?: { shield?: TavroShieldApi } }).api = { shield: api }
  return api
}

async function openGuide(): Promise<void> {
  render(<TavroShieldChip agent="claude" />)
  fireEvent.click(await screen.findByTestId('tavro-shield-chip'))
  await screen.findByTestId('tavro-shield-guide')
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  delete (window as unknown as { api?: unknown }).api
})

describe('TavroShieldPopover full isolation setup', () => {
  it('shows a setup button when isolation is on but the environment is not ready', async () => {
    install(snapshot('container', runtime()))
    await openGuide()
    expect(screen.getByTestId('shield-guide-vm-setup-btn').textContent).toContain(
      'Set up isolation'
    )
  })

  it('starts setup when the user picks full isolation and the app is already installed', async () => {
    const api = install(snapshot('standard', runtime({ state: 'stopped' })))
    await openGuide()
    fireEvent.click(screen.getByTestId('shield-guide-mode-container'))
    await waitFor(() => expect(api.setupShieldVmIsolation).toHaveBeenCalledTimes(1))
    expect(await screen.findByTestId('shield-guide-vm-progress')).toBeTruthy()
    expect(screen.getByTestId('shield-guide-vm-setup-btn').hasAttribute('disabled')).toBe(true)
  })

  it('shows a download button when no isolation app is installed', async () => {
    const api = install(
      snapshot(
        'container',
        runtime({ state: 'missing', installedAppName: undefined, vmName: null })
      )
    )
    await openGuide()
    fireEvent.click(screen.getByTestId('shield-guide-vm-setup-btn'))
    await waitFor(() => expect(api.openShieldVmInstallPage).toHaveBeenCalledTimes(1))
    expect(api.setupShieldVmIsolation).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('shield-guide-vm-redetect'))
    await waitFor(() => expect(api.probeShieldVmRuntime).toHaveBeenCalled())
  })

  it('keeps a retry button after setup fails and clears it once the environment is ready', async () => {
    const current = snapshot('container', runtime())
    const ready = runtime({ available: true, state: 'running' })
    const api = install(current)
    const setup = vi.mocked(api.setupShieldVmIsolation!)
    setup
      .mockRejectedValueOnce(
        new Error(
          "Error invoking remote method 'shield:setupVmIsolation': Error: connect ECONNREFUSED"
        )
      )
      .mockImplementationOnce(async () => {
        current.vmRuntime = ready
        return {
          runId: 'done',
          active: false,
          step: 'completed',
          stepIndex: 3,
          totalSteps: 3,
          message: '隔离环境已经准备好',
          vmRuntime: ready,
          updatedAt: 2
        }
      })
    await openGuide()
    fireEvent.click(screen.getByTestId('shield-guide-vm-setup-btn'))
    const error = await screen.findByTestId('shield-guide-vm-error')
    expect(error.textContent).not.toMatch(/ECONNREFUSED|invoking remote method/i)
    const retry = screen.getByTestId('shield-guide-vm-setup-btn')
    expect(retry.textContent).toContain('Try setup again')
    expect(retry.hasAttribute('disabled')).toBe(false)
    fireEvent.click(retry)
    await waitFor(() => expect(screen.queryByTestId('shield-guide-vm-setup-btn')).toBeNull())
    expect(setup).toHaveBeenCalledTimes(2)
  })

  it('does not start setup when saving full isolation fails or stays off container', async () => {
    const failed = install(snapshot('standard', runtime({ state: 'stopped' })))
    let rejectSave: (error: Error) => void = () => {}
    const saveGate = new Promise<ShieldSnapshot>((_resolve, reject) => {
      rejectSave = reject
    })
    failed.updateShieldSettings = vi.fn(() => saveGate)
    await openGuide()
    fireEvent.click(screen.getByTestId('shield-guide-mode-container'))
    await waitFor(() => expect(failed.updateShieldSettings).toHaveBeenCalled())
    rejectSave(new Error('save failed'))
    await act(async () => {
      await saveGate.catch(() => undefined)
    })
    expect(failed.setupShieldVmIsolation).not.toHaveBeenCalled()

    cleanup()
    delete (window as unknown as { api?: unknown }).api
    const kept = install(snapshot('standard', runtime({ state: 'stopped' })))
    let finishSave: (value: ShieldSnapshot) => void = () => {}
    const keptGate = new Promise<ShieldSnapshot>((resolve) => {
      finishSave = resolve
    })
    kept.updateShieldSettings = vi.fn(() => keptGate)
    await openGuide()
    fireEvent.click(screen.getByTestId('shield-guide-mode-container'))
    await waitFor(() => expect(kept.updateShieldSettings).toHaveBeenCalled())
    finishSave(snapshot('standard', runtime({ state: 'stopped' })))
    await act(async () => {
      await keptGate
    })
    expect(kept.setupShieldVmIsolation).not.toHaveBeenCalled()
  })
})

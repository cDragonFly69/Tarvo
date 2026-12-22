// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import { TavroShieldChip } from './TavroShieldChip'
import type { ShieldSnapshot, TavroShieldApi } from './shield-panel-types'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

function containerSnapshot(overrides: Partial<ShieldSnapshot> = {}): ShieldSnapshot {
  return {
    engine: 'claude',
    account: {
      id: 'acc-1',
      label: 'work@example.com',
      boundNodeId: 'node-us',
      trustedExit: null
    },
    settings: {
      tier: 'container',
      killSwitchEnabled: true,
      driftGuardEnabled: true,
      privacySanitizeEnabled: true
    },
    exit: null,
    trustedExit: null,
    driftDetected: false,
    proxyConnected: true,
    lastProbedAt: Date.now(),
    checks: [],
    nodes: [
      {
        id: 'node-us',
        label: 'US West Node',
        protocol: 'socks5',
        host: '127.0.0.1',
        port: 1080
      }
    ],
    vmRuntime: {
      available: false,
      backend: 'orbstack',
      version: null,
      vmName: 'orbstack',
      state: 'stopped',
      installHint: '启动 OrbStack',
      installedAppName: 'OrbStack'
    },
    ...overrides
  }
}

function step(overrides: Partial<ShieldVmSetupProgress>): ShieldVmSetupProgress {
  return {
    runId: 'run-1',
    active: true,
    step: 'starting-vm',
    stepIndex: 1,
    totalSteps: 3,
    appName: 'OrbStack',
    message: '正在启动 OrbStack…',
    updatedAt: 1,
    ...overrides
  }
}

function installApi(initial: ShieldSnapshot): {
  api: TavroShieldApi
  state: { snapshot: ShieldSnapshot }
} {
  const state = { snapshot: initial }
  const api: TavroShieldApi = {
    getShieldSnapshot: vi.fn(async () => state.snapshot),
    updateShieldSettings: vi.fn(async (patch) => {
      state.snapshot = { ...state.snapshot, settings: { ...state.snapshot.settings, ...patch } }
      return state.snapshot
    }),
    upsertShieldNode: vi.fn(async () => state.snapshot),
    deleteShieldNode: vi.fn(async () => state.snapshot),
    testShieldNode: vi.fn(async () => ({ nodeId: 'node-us', ok: true, latencyMs: 10 })),
    bindShieldAccount: vi.fn(async () => state.snapshot),
    clearShieldTrustedExit: vi.fn(async () => state.snapshot),
    probeShieldHealth: vi.fn(async () => state.snapshot),
    exportRedactedShieldReport: vi.fn(async () => 'report'),
    probeShieldVmRuntime: vi.fn(async () => state.snapshot.vmRuntime!),
    setupShieldVmIsolation: vi.fn(async () => step({ active: false, step: 'completed' })),
    getShieldVmSetupProgress: vi.fn(async () => null)
  }
  ;(window as unknown as { api?: { shield?: TavroShieldApi } }).api = { shield: api }
  return { api, state }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

beforeEach(() => {
  vi.useRealTimers()
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { api?: unknown }).api
})

describe('full isolation setup recovery', () => {
  it('restores 350ms polling for an active run found on reopen and exits loading on a non-active frame', async () => {
    const { api } = installApi(containerSnapshot())
    const frames: (ShieldVmSetupProgress | null)[] = [
      step({ runId: 'run-9', active: true, step: 'waiting-ready', stepIndex: 2 }),
      step({
        runId: 'run-9',
        active: false,
        step: 'completed',
        stepIndex: 3,
        message: '已开启完全隔离'
      })
    ]
    let index = 0
    vi.mocked(api.getShieldVmSetupProgress!).mockImplementation(async () => {
      const frame = frames[Math.min(index, frames.length - 1)]
      index += 1
      return frame
    })

    render(<TavroShieldChip agent="claude" />)
    fireEvent.click(await screen.findByTestId('tavro-shield-chip'))

    await screen.findByTestId('shield-vm-setup-progress')
    await waitFor(() =>
      expect(screen.getByTestId('shield-vm-setup-progress').textContent).toContain('2/3')
    )

    await waitFor(() => expect(screen.queryByTestId('shield-vm-setup-progress')).toBeNull(), {
      timeout: 2000
    })
    expect(vi.mocked(api.getShieldVmSetupProgress!).mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(vi.mocked(api.getShieldSnapshot!).mock.calls.length).toBeGreaterThanOrEqual(2)
    const finalProgress = screen.queryByTestId('shield-vm-setup-progress')
    expect(finalProgress).toBeNull()
  })

  it('drops late progress from the previous failed run after retry so it cannot flash back', async () => {
    const { api } = installApi(containerSnapshot())
    const setup = deferred<ShieldVmSetupProgress>()
    let resolveStalePoll!: () => void
    const stalePoll = new Promise<void>((resolve) => {
      resolveStalePoll = resolve
    })
    let calls = 0
    let clicked = false
    vi.mocked(api.setupShieldVmIsolation!)
      .mockImplementationOnce(() => {
        clicked = true
        return setup.promise
      })
      .mockImplementationOnce(async () =>
        step({ runId: 'run-2', active: true, step: 'waiting-ready', stepIndex: 2 })
      )
    vi.mocked(api.getShieldVmSetupProgress!).mockImplementation(async () => {
      if (!clicked) {
        return null
      }
      calls += 1
      if (calls === 1) {
        return step({ runId: 'run-1', active: true, step: 'waiting-ready', stepIndex: 2 })
      }
      if (calls === 2) {
        await stalePoll
        return step({ runId: 'run-1', active: true, step: 'waiting-ready', stepIndex: 2 })
      }
      return step({ runId: 'run-2', active: true, step: 'waiting-ready', stepIndex: 2 })
    })

    render(<TavroShieldChip agent="claude" />)
    fireEvent.click(await screen.findByTestId('tavro-shield-chip'))
    fireEvent.click(await screen.findByTestId('shield-launch-vm-btn'))
    await screen.findByTestId('shield-vm-setup-progress')
    act(() => {
      setup.resolve(
        step({
          runId: 'run-1',
          active: false,
          step: 'failed',
          stepIndex: 2,
          message: '等待 OrbStack 启动超时，请确认软件已正常运行后点击重试。',
          error: '等待 OrbStack 启动超时，请确认软件已正常运行后点击重试。'
        })
      )
      resolveStalePoll()
    })
    await screen.findByTestId('shield-vm-setup-error', undefined, { timeout: 2000 })

    const retryBtn = await screen.findByTestId('shield-launch-vm-btn')
    fireEvent.click(retryBtn)
    await waitFor(() => expect(screen.queryByTestId('shield-vm-setup-error')).toBeNull())
    await waitFor(() =>
      expect(screen.getByTestId('shield-vm-setup-progress').textContent).toContain('2/3')
    )
    expect(api.setupShieldVmIsolation).toHaveBeenCalledTimes(2)
    // The late frame from the old run must never bring the error back.
    expect(screen.queryByTestId('shield-vm-setup-error')).toBeNull()
  })

  it('does not start a second concurrent setup when launch is clicked repeatedly', async () => {
    const { api } = installApi(containerSnapshot())
    const setup = deferred<ShieldVmSetupProgress>()
    vi.mocked(api.setupShieldVmIsolation!).mockImplementation(() => setup.promise)

    render(<TavroShieldChip agent="claude" />)
    fireEvent.click(await screen.findByTestId('tavro-shield-chip'))
    const launchBtn = await screen.findByTestId('shield-launch-vm-btn')
    fireEvent.click(launchBtn)
    fireEvent.click(launchBtn)
    fireEvent.click(launchBtn)

    await screen.findByTestId('shield-vm-setup-progress')
    await act(async () => {
      setup.resolve(step({ runId: 'run-5', active: false, step: 'completed', stepIndex: 3 }))
      await setup.promise
    })
    expect(api.setupShieldVmIsolation).toHaveBeenCalledTimes(1)
  })

  it('maps raw IPC error text to plain-language copy when setup throws', async () => {
    const { api } = installApi(containerSnapshot())
    vi.mocked(api.setupShieldVmIsolation!).mockRejectedValue(
      new Error(
        "Error invoking remote method 'shield:setupVmIsolation': Error: connect ECONNREFUSED 127.0.0.1:7890"
      )
    )

    render(<TavroShieldChip agent="claude" />)
    fireEvent.click(await screen.findByTestId('tavro-shield-chip'))
    fireEvent.click(await screen.findByTestId('shield-launch-vm-btn'))

    const error = await screen.findByTestId('shield-vm-setup-error')
    expect(error.textContent).not.toMatch(/invoking remote method|ECONNREFUSED|Error|127\.0\.0\.1/i)
    expect(error.textContent).toMatch(/[\u4e00-\u9fa5]/)
  })

  it('stops the 3.5s runtime poll while document is hidden and resumes once visible again', async () => {
    const { api } = installApi(containerSnapshot())
    vi.mocked(api.probeShieldVmRuntime!).mockImplementation(async () => ({
      ...containerSnapshot().vmRuntime!,
      state: 'stopped',
      available: false
    }))

    render(<TavroShieldChip agent="claude" />)
    fireEvent.click(await screen.findByTestId('tavro-shield-chip'))
    await waitFor(() => expect(api.probeShieldVmRuntime).toHaveBeenCalled())

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((r) => setTimeout(r, 3800))
    })
    const callsWhileHidden = vi.mocked(api.probeShieldVmRuntime!).mock.calls.length

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((r) => setTimeout(r, 4500))
    })
    expect(callsWhileHidden).toBe(1)
    expect(vi.mocked(api.probeShieldVmRuntime!).mock.calls.length).toBeGreaterThan(callsWhileHidden)
  }, 15000)
})

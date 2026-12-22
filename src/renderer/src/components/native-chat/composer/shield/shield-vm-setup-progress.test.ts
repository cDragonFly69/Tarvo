import { describe, expect, it, vi } from 'vitest'
import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import { createIdleShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import {
  applyShieldVmSetupProgress,
  failedShieldVmSetupProgress,
  judgeShieldVmSetupFrame,
  pendingVmSetupProgress,
  type VmSetupProgressSink
} from './shield-vm-setup-progress'

function frame(overrides: Partial<ShieldVmSetupProgress>): ShieldVmSetupProgress {
  return {
    runId: 'run-1',
    active: true,
    step: 'starting-vm',
    stepIndex: 1,
    totalSteps: 3,
    message: '正在启动 OrbStack…',
    updatedAt: 1,
    ...overrides
  }
}

function createSink() {
  const sink = {
    setProgress: vi.fn(),
    setNotice: vi.fn(),
    commitSnapshot: vi.fn(),
    clearActiveRun: vi.fn(),
    stopPolling: vi.fn(),
    refreshPanel: vi.fn()
  }
  return sink satisfies VmSetupProgressSink
}

describe('shield vm setup progress state machine', () => {
  it('keeps an active frame visible and lets a non-active terminal frame end loading and refresh', () => {
    const sink = createSink()
    const active = frame({ runId: 'run-1', active: true, step: 'waiting-ready', stepIndex: 2 })
    expect(judgeShieldVmSetupFrame(active, null)).toBe('apply')
    applyShieldVmSetupProgress(active, sink)
    expect(sink.setProgress).toHaveBeenLastCalledWith(active)
    expect(sink.stopPolling).not.toHaveBeenCalled()
    expect(sink.refreshPanel).not.toHaveBeenCalled()

    const completed = frame({
      runId: 'run-1',
      active: false,
      step: 'completed',
      stepIndex: 3,
      message: '已开启完全隔离'
    })
    expect(judgeShieldVmSetupFrame(completed, 'run-1')).toBe('apply')
    applyShieldVmSetupProgress(completed, sink)
    expect(sink.setProgress).toHaveBeenLastCalledWith({
      ...completed,
      error: '已开启完全隔离'
    })
    expect(sink.setNotice).toHaveBeenCalledWith('已开启完全隔离')
    expect(sink.stopPolling).toHaveBeenCalledTimes(1)
    expect(sink.refreshPanel).toHaveBeenCalledTimes(1)
  })

  it('treats an idle frame as a non-active terminal state even when a run was shown', () => {
    const sink = createSink()
    const idle = createIdleShieldVmSetupProgress()
    expect(judgeShieldVmSetupFrame(idle, 'run-1')).toBe('apply')
    applyShieldVmSetupProgress(idle, sink)
    expect(sink.setProgress).toHaveBeenLastCalledWith(null)
    expect(sink.stopPolling).toHaveBeenCalledTimes(1)
    expect(sink.refreshPanel).toHaveBeenCalledTimes(1)
    expect(sink.setNotice).not.toHaveBeenCalled()
  })

  it('drops only a late active frame from a different runId after a newer run is shown', () => {
    expect(judgeShieldVmSetupFrame(frame({ runId: 'old-run', active: true }), 'new-run')).toBe(
      'ignore-stale-run'
    )
    // A failed/completed frame from the old run must still be applied: it ends loading.
    expect(
      judgeShieldVmSetupFrame(frame({ runId: 'old-run', active: false, step: 'failed' }), 'new-run')
    ).toBe('apply')
    expect(judgeShieldVmSetupFrame(frame({ runId: 'new-run', active: true }), 'new-run')).toBe(
      'apply'
    )
    expect(judgeShieldVmSetupFrame(frame({ runId: 'new-run', active: true }), null)).toBe('apply')
    // A pending placeholder shown before the first real frame accepts whichever run answers first.
    expect(judgeShieldVmSetupFrame(frame({ runId: 'run-2', active: true }), 'pending-3')).toBe(
      'apply'
    )
  })

  it('maps a setup failure to a plain-language message without raw IPC text', () => {
    const failed = failedShieldVmSetupProgress(
      new Error('Error invoking remote method shield:setupVmIsolation: EPERM not permitted'),
      'failed-3',
      'OrbStack'
    )
    expect(failed).toMatchObject({
      runId: 'failed-3',
      active: false,
      step: 'failed',
      appName: 'OrbStack'
    })
    expect(failed.error).toContain('权限')
    expect(failed.error).not.toMatch(/EPERM|invoking remote method|shield:setup/i)
  })

  it('builds a pending active frame from the runtime snapshot', () => {
    const pending = pendingVmSetupProgress(
      {
        available: false,
        backend: 'orbstack',
        version: null,
        vmName: 'orbstack',
        state: 'stopped',
        installHint: '',
        installedAppName: 'OrbStack'
      },
      7
    )
    expect(pending).toMatchObject({
      runId: 'pending-7',
      active: true,
      step: 'starting-vm',
      stepIndex: 1,
      appName: 'OrbStack'
    })
    expect(pending.message).toContain('OrbStack')
  })
})

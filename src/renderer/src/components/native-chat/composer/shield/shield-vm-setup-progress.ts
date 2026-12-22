import {
  SHIELD_VM_SETUP_IDLE_RUN_ID,
  type ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'
import { toPlainShieldUiError } from './shield-panel-view-model'
import type { ShieldSnapshot } from './shield-panel-types'

export type VmSetupProgressSink = {
  setProgress: (progress: ShieldVmSetupProgress | null) => void
  setNotice: (notice: string | null) => void
  commitSnapshot: (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void
  clearActiveRun: () => void
  stopPolling: () => void
  refreshPanel: () => void
}

/** Why a progress frame from main may or may not replace what the panel shows. */
export type VmSetupFrameVerdict = 'apply' | 'ignore-stale-run'

/**
 * Non-active frames are never dropped: a run that finished, failed, or fell back to idle while
 * the panel was closed ends the loading state and refreshes the panel. Only a different, still
 * active runId arriving after a new run was already shown is treated as a late response.
 */
export function judgeShieldVmSetupFrame(
  progress: ShieldVmSetupProgress,
  shownRunId: string | null
): VmSetupFrameVerdict {
  if (progress.active) {
    if (!shownRunId || shownRunId.startsWith('pending-')) {
      return 'apply'
    }
    return progress.runId !== shownRunId ? 'ignore-stale-run' : 'apply'
  }
  return 'apply'
}

export function applyShieldVmSetupProgress(
  progress: ShieldVmSetupProgress,
  sink: VmSetupProgressSink
): void {
  if (progress.active) {
    sink.setProgress(progress)
    return
  }
  if (progress.runId === SHIELD_VM_SETUP_IDLE_RUN_ID || !progress.message) {
    sink.clearActiveRun()
    sink.setProgress(null)
    sink.stopPolling()
    sink.refreshPanel()
    return
  }
  const message = progress.message
  sink.setProgress({ ...progress, message, error: message })
  if (progress.step === 'completed') {
    sink.setNotice(message)
  }
  sink.clearActiveRun()
  sink.stopPolling()
  if (progress.vmRuntime) {
    const runtime = progress.vmRuntime
    sink.commitSnapshot((prev) => ({ ...prev, vmRuntime: runtime }))
  }
  sink.refreshPanel()
}

export function failedShieldVmSetupProgress(
  cause: unknown,
  runId: string,
  appName?: 'OrbStack' | 'Docker'
): ShieldVmSetupProgress {
  const message = toPlainShieldUiError(cause, '一键配置没有成功，请稍后点击重试。')
  return {
    runId,
    active: false,
    step: 'failed',
    stepIndex: 1,
    totalSteps: 3,
    ...(appName ? { appName } : {}),
    message,
    error: message,
    updatedAt: Date.now()
  }
}

export function pendingVmSetupProgress(
  runtime: ShieldSnapshot['vmRuntime'],
  nonce: number
): ShieldVmSetupProgress {
  const appName = runtime?.installedAppName
  const alreadyRunning = runtime?.state === 'running'
  return {
    runId: `pending-${nonce}`,
    active: true,
    step: alreadyRunning ? 'configuring-isolation' : 'starting-vm',
    stepIndex: alreadyRunning ? 3 : 1,
    totalSteps: 3,
    ...(appName ? { appName } : {}),
    message: alreadyRunning ? '正在完成完全隔离配置与体检…' : `正在启动 ${appName ?? 'OrbStack'}…`,
    updatedAt: Date.now()
  }
}

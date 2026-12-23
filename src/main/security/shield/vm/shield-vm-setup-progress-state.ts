import { randomUUID } from 'node:crypto'
import {
  createIdleShieldVmSetupProgress,
  type ShieldVmSetupProgress,
  type ShieldVmSetupStep
} from '../../../../shared/security/shield-types'

let latest: ShieldVmSetupProgress = createIdleShieldVmSetupProgress()
let lastAutoUpdateRunId: string | null = null

// Same step shape as a one-click setup, so the panel renders the rebuild as step 3 of 3.
const AUTO_UPDATE_STEP = 'configuring-isolation' satisfies ShieldVmSetupStep
const AUTO_UPDATE_STEP_INDEX = 3
const AUTO_UPDATE_TOTAL_STEPS = 3
const AUTO_UPDATE_START_MESSAGE = '正在自动更新隔离运行环境，请稍候…'
const AUTO_UPDATE_FAILED_MESSAGE = '自动更新隔离运行环境失败，请稍候点击重试。'

export function readShieldVmSetupProgress(): ShieldVmSetupProgress {
  return { ...latest }
}

export function writeShieldVmSetupProgress(progress: ShieldVmSetupProgress): ShieldVmSetupProgress {
  latest = { ...progress }
  return { ...latest }
}

export function resetShieldVmSetupProgressState(): void {
  latest = createIdleShieldVmSetupProgress()
  lastAutoUpdateRunId = null
}

function autoUpdateFrame(runId: string, message: string): ShieldVmSetupProgress {
  return {
    runId,
    active: true,
    step: AUTO_UPDATE_STEP,
    stepIndex: AUTO_UPDATE_STEP_INDEX,
    totalSteps: AUTO_UPDATE_TOTAL_STEPS,
    message,
    updatedAt: Date.now()
  }
}

// Progress callback shared by the one-click setup and the send-triggered auto rebuild.
// An inactive state opens an auto run with the plain-language start copy; an active run keeps its
// runId and step, and only its visible wording changes.
export function noteShieldVmSetupProgress(message: string): void {
  const current = latest
  if (!current.active) {
    lastAutoUpdateRunId = randomUUID()
    latest = autoUpdateFrame(lastAutoUpdateRunId, AUTO_UPDATE_START_MESSAGE)
    return
  }
  latest = { ...current, message, updatedAt: Date.now() }
}

// A send-triggered rebuild ends its own auto run; a manual one-click run is left alone.
// A finished rebuild clears its run so the next rebuild shows again; a failure stays visible.
export function settleShieldVmAutoUpdate(error?: string): ShieldVmSetupProgress {
  const current = latest
  if (!lastAutoUpdateRunId) {
    return { ...current }
  }
  const stillAuto = current.runId === lastAutoUpdateRunId
  lastAutoUpdateRunId = null
  if (!stillAuto) {
    // A one-click run took the shared status row: its own run updates and finishes it.
    return { ...current }
  }
  latest =
    error === undefined
      ? createIdleShieldVmSetupProgress()
      : {
          ...current,
          active: false,
          step: 'failed',
          message: AUTO_UPDATE_FAILED_MESSAGE,
          error: AUTO_UPDATE_FAILED_MESSAGE,
          updatedAt: Date.now()
        }
  return { ...latest }
}

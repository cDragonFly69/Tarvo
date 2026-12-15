import type { BrowserWindow } from 'electron'
import { mainProcessState as state } from '../main-process-state'
import { deferUntilComposerTimeToType } from '../deferred-startup-task'

// Sync disk work (95-280ms measured under load) must wait until the first input is actually usable.
export const AGENT_LAUNCH_RECORD_WARMUP_DELAY_MS = 1_500
export const AGENT_LAUNCH_RECORD_WARMUP_FALLBACK_MS = 5_000
export const AGENT_LAUNCH_RECORD_WARMUP_TASK_NAME = 'agent-launch-record-warmup'

/** Warm once startup settles and a launch-capable client connects, avoiding first-launch disk cost. */
function markStartupSettled(): void {
  state.core.runtime?.noteAgentLaunchStartupSettled()
}

function warmDeferred(fallbackMs: number): void {
  deferUntilComposerTimeToType(AGENT_LAUNCH_RECORD_WARMUP_TASK_NAME, markStartupSettled, {
    fallbackMs
  })
}

/** Defer until the renderer reports its primary input ready, with a bounded fallback. */
export function scheduleAgentLaunchRecordWarmup(window: BrowserWindow | null): void {
  const fallbackMs = window
    ? AGENT_LAUNCH_RECORD_WARMUP_FALLBACK_MS
    : AGENT_LAUNCH_RECORD_WARMUP_DELAY_MS
  if (!window || window.isDestroyed() || !window.webContents.isLoading()) {
    warmDeferred(fallbackMs)
    return
  }
  window.webContents.once('did-finish-load', () => warmDeferred(fallbackMs))
}

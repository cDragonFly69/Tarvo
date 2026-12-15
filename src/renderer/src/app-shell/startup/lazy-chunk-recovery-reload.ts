import { prepareRendererForAppRestart } from '../../../../shared/app-lifecycle/shutdown/renderer-restart-preparation'
import { TAVRO_RENDERER_UNLOAD_PREVENTED_EVENT } from '../../../../shared/app-lifecycle/shutdown/renderer-shutdown-events'
import {
  TAVRO_APP_RESTART_ABORTED_EVENT,
  TAVRO_APP_RESTART_STARTED_EVENT
} from '../../../../shared/updater/updater-renderer-events'

// Bare reloads are vetoed by dirty tabs; restart preparation backs them up first.

export type LazyChunkRecoveryReloadOutcome =
  /** Hot-exit backup or the session checkpoint refused; unsaved work stays put. */
  | 'checkpoint-refused'
  /** Something still vetoed beforeunload after the restart latch was armed. */
  | 'unload-vetoed'
  /** No veto signal, but the document outlived the grace window. */
  | 'never-landed'
  /** The host rejected the reload request before navigation could begin. */
  | 'request-failed'

// Paired-web hosts may veto navigation without emitting the Electron signal.
const RELOAD_SETTLE_GRACE_MS = 10_000

type RefusedNavigationWait = {
  outcome: Promise<'unload-vetoed' | 'never-landed'>
  cancel: () => void
}

function waitForRefusedNavigation(win: Window): RefusedNavigationWait {
  let graceTimer: ReturnType<typeof setTimeout> | undefined
  let onUnloadPrevented: () => void = () => undefined
  const cancel = (): void => {
    if (graceTimer !== undefined) {
      clearTimeout(graceTimer)
      graceTimer = undefined
    }
    win.removeEventListener(TAVRO_RENDERER_UNLOAD_PREVENTED_EVENT, onUnloadPrevented)
  }
  const outcome = new Promise<'unload-vetoed' | 'never-landed'>((resolve) => {
    const settle = (result: 'unload-vetoed' | 'never-landed'): void => {
      cancel()
      resolve(result)
    }
    onUnloadPrevented = () => settle('unload-vetoed')
    win.addEventListener(TAVRO_RENDERER_UNLOAD_PREVENTED_EVENT, onUnloadPrevented)
    graceTimer = setTimeout(() => settle('never-landed'), RELOAD_SETTLE_GRACE_MS)
  })
  return { outcome, cancel }
}

/** Resolves only if the navigation is refused; a landed reload destroys this document. */
export async function requestLazyChunkRecoveryReload(
  win: Window,
  // Hosts without a preload bridge stage durably in-process; nothing to join.
  awaitCheckpoint: () => Promise<void> = () =>
    window.api?.app?.awaitBeforeUnloadCheckpoint?.() ?? Promise.resolve()
): Promise<LazyChunkRecoveryReloadOutcome> {
  try {
    await prepareRendererForAppRestart(win, {
      startedEventName: TAVRO_APP_RESTART_STARTED_EVENT,
      abortedEventName: TAVRO_APP_RESTART_ABORTED_EVENT,
      awaitCheckpoint
    })
  } catch {
    // Never reload over editor buffers that could not be backed up.
    return 'checkpoint-refused'
  }

  let cancelRefusalWait = (): void => undefined
  try {
    const refused = waitForRefusedNavigation(win)
    cancelRefusalWait = refused.cancel
    win.location.reload()
    return await refused.outcome
  } catch {
    return 'request-failed'
  } finally {
    cancelRefusalWait()
    // A surviving document must not retain the restart latch.
    win.dispatchEvent(new Event(TAVRO_APP_RESTART_ABORTED_EVENT))
  }
}

type DesktopRelaunchWindow = Window & {
  __TAVRO_WEB_CLIENT__?: boolean
  api?: { app?: { relaunch?: () => Promise<void> } }
}

function desktopRelaunch(win: Window): (() => Promise<void>) | null {
  const candidate = win as DesktopRelaunchWindow
  if (candidate.__TAVRO_WEB_CLIENT__ === true) {
    return null
  }
  const relaunch = candidate.api?.app?.relaunch
  return typeof relaunch === 'function' ? () => relaunch() : null
}

function isRestartCheckpointRefusal(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /checkpoint|beforeunload|hot.?exit|unsaved/i.test(message)
}

export const LAZY_CHUNK_RELAUNCH_GUARD_KEY = 'tavro:lazy-chunk-relaunch-at'
export const LAZY_CHUNK_RELAUNCH_COOLDOWN_MS = 60_000

function claimCrossProcessRelaunch(win: Window, now = Date.now()): boolean {
  try {
    const raw = win.localStorage.getItem(LAZY_CHUNK_RELAUNCH_GUARD_KEY)
    if (raw !== null) {
      const previous = Number(raw)
      // Fail closed on clock rollback or corrupt timestamps instead of looping restarts.
      if (!Number.isFinite(previous) || previous <= 0) {
        return false
      }
      const age = now - previous
      if (age < 0 || age < LAZY_CHUNK_RELAUNCH_COOLDOWN_MS) {
        return false
      }
    }
    win.localStorage.setItem(LAZY_CHUNK_RELAUNCH_GUARD_KEY, String(now))
    return true
  } catch {
    // Storage blocked or unwritable cannot prove the restart budget: refuse automatic relaunch.
    return false
  }
}

function releaseCrossProcessRelaunch(win: Window): void {
  try {
    win.localStorage.removeItem(LAZY_CHUNK_RELAUNCH_GUARD_KEY)
  } catch {
    // A refused relaunch leaves the guard expired; storage errors must not mask the outcome.
  }
}

/**
 * Recovers a failed lazy chunk by restarting the packaged main process: a replaced app.asar
 * otherwise leaves the old process serving stale chunk URLs and the renderer reload goes blank.
 * Falls back to the renderer reload path on hosts without the desktop relaunch bridge.
 */
export async function requestLazyChunkRecoveryRestart(
  win: Window,
  awaitCheckpoint: () => Promise<void> = () =>
    window.api?.app?.awaitBeforeUnloadCheckpoint?.() ?? Promise.resolve()
): Promise<LazyChunkRecoveryReloadOutcome> {
  const relaunch = desktopRelaunch(win)
  if (!relaunch) {
    return requestLazyChunkRecoveryReload(win, awaitCheckpoint)
  }
  if (!claimCrossProcessRelaunch(win)) {
    return 'request-failed'
  }
  let cancelRefusalWait = (): void => undefined
  try {
    const refused = waitForRefusedNavigation(win)
    cancelRefusalWait = refused.cancel
    // The preload relaunch runs restart preparation (hot-exit backup + checkpoint) before IPC.
    await relaunch()
    const outcome = await refused.outcome
    // A surviving document must not retain the restart latch when the relaunch never lands.
    win.dispatchEvent(new Event(TAVRO_APP_RESTART_ABORTED_EVENT))
    return outcome
  } catch (error) {
    releaseCrossProcessRelaunch(win)
    return isRestartCheckpointRefusal(error) ? 'checkpoint-refused' : 'request-failed'
  } finally {
    cancelRefusalWait()
  }
}

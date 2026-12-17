import { getWindowEngaged, subscribeWindowEngaged } from './window-engagement'
import { releaseRetainedHiddenWebgl } from '@/lib/pane-manager/terminal-rendering/terminal-webgl-hidden-retention'

/** Hidden worktree WebGL contexts are only a switch-back cache; release them after the window stays inactive. */
export const WINDOW_IDLE_GL_RELEASE_MS = 30_000

let timer: ReturnType<typeof setTimeout> | null = null
let stopWatching: (() => void) | null = null

function cancelTimer(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

function syncWindowIdleRelease(): void {
  if (getWindowEngaged()) {
    cancelTimer()
    return
  }
  if (timer !== null) {
    return
  }
  timer = setTimeout(() => {
    timer = null
    if (!getWindowEngaged()) {
      releaseRetainedHiddenWebgl()
    }
  }, WINDOW_IDLE_GL_RELEASE_MS)
  timer.unref?.()
}

/** Starts the single window-idle cleanup watcher; returns an unsubscribe hook for hot reload. */
export function installWindowIdleMemoryRelease(): () => void {
  if (!stopWatching) {
    stopWatching = subscribeWindowEngaged(syncWindowIdleRelease)
  }
  syncWindowIdleRelease()
  return () => {
    cancelTimer()
    stopWatching?.()
    stopWatching = null
  }
}

import { useSyncExternalStore } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { CLAUDE_CIRCLE_LOADER_IDS, type ClaudeCircleLoaderId } from './claude-circle-loaders'

export const CLAUDE_CIRCLE_LOADER_DWELL_MS = 4000

const listeners = new Set<() => void>()
let position = 0
let stopInterval: (() => void) | null = null

function advance(): void {
  position = (position + 1) % CLAUDE_CIRCLE_LOADER_IDS.length
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  stopInterval ??= installWindowVisibilityInterval({
    run: advance,
    runOnInstall: false,
    intervalMs: CLAUDE_CIRCLE_LOADER_DWELL_MS
  })
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopInterval?.()
      stopInterval = null
      // Short activities end before a tick, so each one still hands over to the next figure.
      advance()
    }
  }
}

const subscribeNothing = (): (() => void) => () => {}
const readLoaderId = (): ClaudeCircleLoaderId => CLAUDE_CIRCLE_LOADER_IDS[position]

/** Every live glyph shares one position, so all 24 figures play before any repeats. */
export function useRotatingClaudeCircleLoader(paused: boolean): ClaudeCircleLoaderId {
  return useSyncExternalStore(paused ? subscribeNothing : subscribe, readLoaderId)
}

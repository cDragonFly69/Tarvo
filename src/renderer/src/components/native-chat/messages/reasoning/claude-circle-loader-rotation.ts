import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY,
  type ClaudeCircleLoaderActivity,
  type ClaudeCircleLoaderId
} from './claude-circle-loaders'

export const CLAUDE_CIRCLE_LOADER_TURN_MS = 4000
/** Most commands finish in half a second; a figure needs longer than that to be seen. */
export const CLAUDE_CIRCLE_LOADER_MIN_MS = 1200

const listeners = new Set<() => void>()
let position = 0
let stopInterval: (() => void) | null = null

function advance(): void {
  position += 1
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  stopInterval ??= installWindowVisibilityInterval({
    run: advance,
    runOnInstall: false,
    intervalMs: CLAUDE_CIRCLE_LOADER_TURN_MS
  })
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopInterval?.()
      stopInterval = null
      // A stretch shorter than one turn still hands the next one a different figure.
      advance()
    }
  }
}

const subscribeNothing = (): (() => void) => () => {}
const readPosition = (): number => position

export function useClaudeCircleLoader(
  activity: ClaudeCircleLoaderActivity,
  paused: boolean
): ClaudeCircleLoaderId {
  const figures: readonly ClaudeCircleLoaderId[] = CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY[activity]
  const turn = useSyncExternalStore(
    paused || figures.length === 1 ? subscribeNothing : subscribe,
    readPosition
  )
  const due = figures[turn % figures.length]
  const [shown, setShown] = useState(due)
  const shownAt = useRef(0)
  useEffect(() => {
    shownAt.current = Date.now()
  }, [shown])
  useEffect(() => {
    if (due === shown) {
      return
    }
    const wait = Math.max(0, shownAt.current + CLAUDE_CIRCLE_LOADER_MIN_MS - Date.now())
    const timer = setTimeout(() => setShown(due), wait)
    return () => clearTimeout(timer)
  }, [due, shown])
  return shown
}

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'

export const LIVE_FIGURE_TURN_MS = 4000
/** Most commands finish in half a second; a figure needs longer than that to be seen. */
export const LIVE_FIGURE_MIN_MS = 1200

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
    intervalMs: LIVE_FIGURE_TURN_MS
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

/** The figure to draw now: moves through `figures`, and holds each long enough to be seen. */
export function useLiveFigure<Figure>(figures: readonly Figure[], paused: boolean): Figure {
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
    const wait = Math.max(0, shownAt.current + LIVE_FIGURE_MIN_MS - Date.now())
    const timer = setTimeout(() => setShown(due), wait)
    return () => clearTimeout(timer)
  }, [due, shown])
  return shown
}

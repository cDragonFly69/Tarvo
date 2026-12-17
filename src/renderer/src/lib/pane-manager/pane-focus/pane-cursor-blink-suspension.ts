import type { Terminal } from '@xterm/xterm'
import { getWindowEngaged, subscribeWindowEngaged } from '@/lib/window-activity/window-engagement'

/**
 * Hidden panes and inactive windows both park xterm's cursor blink timer. On macOS a blinking
 * WebGL canvas keeps committing frames and costs hundreds of MB of GPU memory in the idle app.
 * Restore the parked setting, not the current one, so a terminal configured without blink stays
 * still after either reason clears.
 */
type BlinkPark = { desired: boolean; hidden: boolean; windowPaused: boolean }

const parkedCursorBlink = new WeakMap<Terminal, BlinkPark>()
const liveTerminals = new Set<WeakRef<Terminal>>()
let windowPaused = false
let stopWatchingWindow: (() => void) | null = null

function pruneTerminals(): void {
  for (const ref of liveTerminals) {
    if (ref.deref() === undefined) {
      liveTerminals.delete(ref)
    }
  }
}

function syncTerminal(terminal: Terminal, park: BlinkPark): void {
  const next = park.hidden || park.windowPaused ? false : park.desired
  if (terminal.options.cursorBlink !== next) {
    terminal.options.cursorBlink = next
  }
  if (!park.hidden && !park.windowPaused) {
    parkedCursorBlink.delete(terminal)
  }
}

function parkFor(terminal: Terminal): BlinkPark {
  const existing = parkedCursorBlink.get(terminal)
  if (existing) {
    return existing
  }
  const created: BlinkPark = {
    desired: terminal.options.cursorBlink === true,
    hidden: false,
    windowPaused
  }
  parkedCursorBlink.set(terminal, created)
  return created
}

function syncAllTerminals(): void {
  pruneTerminals()
  for (const ref of liveTerminals) {
    const terminal = ref.deref()
    if (!terminal) {
      continue
    }
    const park = parkFor(terminal)
    park.windowPaused = windowPaused
    syncTerminal(terminal, park)
  }
}

function watchWindowEngagement(): void {
  if (stopWatchingWindow || typeof window === 'undefined') {
    return
  }
  stopWatchingWindow = subscribeWindowEngaged(() => {
    windowPaused = !getWindowEngaged()
    syncAllTerminals()
  })
  windowPaused = !getWindowEngaged()
}

/** Registers a pane terminal so window inactivity can park its blink timer without losing its own setting. */
export function attachTerminalCursorBlinkSuspension(terminal: Terminal): void {
  watchWindowEngagement()
  pruneTerminals()
  if (![...liveTerminals].some((ref) => ref.deref() === terminal)) {
    liveTerminals.add(new WeakRef(terminal))
  }
  const park = parkFor(terminal)
  park.windowPaused = windowPaused
  syncTerminal(terminal, park)
}

/** Removes a disposed terminal; later window changes never touch its options again. */
export function detachTerminalCursorBlinkSuspension(terminal: Terminal): void {
  for (const ref of liveTerminals) {
    if (ref.deref() === terminal || ref.deref() === undefined) {
      liveTerminals.delete(ref)
    }
  }
  parkedCursorBlink.delete(terminal)
}

/** Retained hidden WebGL panes can blink without a DOM blur, redrawing full rows. Suspend both public cursorBlink and overriding DEC mode. */
export function suspendTerminalCursorBlink(terminal: Terminal): void {
  const park = parkFor(terminal)
  park.hidden = true
  syncTerminal(terminal, park)
}

export function resumeTerminalCursorBlink(terminal: Terminal): void {
  const park = parkedCursorBlink.get(terminal)
  if (!park) {
    return
  }
  park.hidden = false
  if (!park.windowPaused) {
    parkedCursorBlink.delete(terminal)
  }
  syncTerminal(terminal, park)
}

/** Apply settings to parked blink state while hidden or inactive; direct option writes would restart the redraw timer. */
export function setTerminalCursorBlinkOption(terminal: Terminal, enabled: boolean): void {
  const park = parkedCursorBlink.get(terminal)
  if (park) {
    park.desired = enabled
    syncTerminal(terminal, park)
    return
  }
  if (windowPaused) {
    const created: BlinkPark = { desired: enabled, hidden: false, windowPaused: true }
    parkedCursorBlink.set(terminal, created)
    syncTerminal(terminal, created)
    return
  }
  terminal.options.cursorBlink = enabled
}

export function isTerminalCursorBlinkSuspended(terminal: Terminal): boolean {
  return parkedCursorBlink.has(terminal)
}

/** Test-only reset for module state between cases. */
export function resetTerminalCursorBlinkSuspension(): void {
  stopWatchingWindow?.()
  stopWatchingWindow = null
  liveTerminals.clear()
  windowPaused = false
}

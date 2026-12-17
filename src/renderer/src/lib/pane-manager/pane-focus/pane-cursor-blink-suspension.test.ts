// @vitest-environment happy-dom
import type { Terminal } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const engagement = vi.hoisted(() => ({
  engaged: true,
  listeners: new Set<() => void>()
}))

vi.mock('@/lib/window-activity/window-engagement', () => ({
  getWindowEngaged: () => engagement.engaged,
  subscribeWindowEngaged: (listener: () => void) => {
    engagement.listeners.add(listener)
    return () => engagement.listeners.delete(listener)
  }
}))

import {
  attachTerminalCursorBlinkSuspension,
  detachTerminalCursorBlinkSuspension,
  isTerminalCursorBlinkSuspended,
  resetTerminalCursorBlinkSuspension,
  resumeTerminalCursorBlink,
  setTerminalCursorBlinkOption,
  suspendTerminalCursorBlink
} from './pane-cursor-blink-suspension'

function terminal(cursorBlink = true): Terminal {
  return { options: { cursorBlink } } as unknown as Terminal
}

function setEngaged(engaged: boolean): void {
  engagement.engaged = engaged
  for (const listener of engagement.listeners) {
    listener()
  }
}

beforeEach(() => {
  engagement.engaged = true
  engagement.listeners.clear()
  resetTerminalCursorBlinkSuspension()
})

afterEach(() => {
  resetTerminalCursorBlinkSuspension()
  engagement.listeners.clear()
})

describe('terminal cursor blink suspension', () => {
  it('parks blinking while the window is inactive and restores the configured state on focus', () => {
    const term = terminal(true)
    attachTerminalCursorBlinkSuspension(term)
    expect(term.options.cursorBlink).toBe(true)

    setEngaged(false)
    expect(term.options.cursorBlink).toBe(false)
    expect(isTerminalCursorBlinkSuspended(term)).toBe(true)

    setEngaged(true)
    expect(term.options.cursorBlink).toBe(true)
    expect(isTerminalCursorBlinkSuspended(term)).toBe(false)
  })

  it('keeps a terminal configured without blink still after inactive and active transitions', () => {
    const term = terminal(false)
    attachTerminalCursorBlinkSuspension(term)
    setEngaged(false)
    expect(term.options.cursorBlink).toBe(false)
    setEngaged(true)
    expect(term.options.cursorBlink).toBe(false)
  })

  it('does not restore hidden panes when the window returns, only when both reasons clear', () => {
    const term = terminal(true)
    attachTerminalCursorBlinkSuspension(term)
    suspendTerminalCursorBlink(term)
    setEngaged(false)
    setEngaged(true)
    expect(term.options.cursorBlink).toBe(false)

    setEngaged(false)
    resumeTerminalCursorBlink(term)
    expect(term.options.cursorBlink).toBe(false)

    setEngaged(true)
    expect(term.options.cursorBlink).toBe(true)
  })

  it('applies settings changes while parked without restarting blink until focus returns', () => {
    const term = terminal(true)
    attachTerminalCursorBlinkSuspension(term)
    setEngaged(false)
    setTerminalCursorBlinkOption(term, false)
    expect(term.options.cursorBlink).toBe(false)
    setEngaged(true)
    expect(term.options.cursorBlink).toBe(false)

    setEngaged(false)
    setTerminalCursorBlinkOption(term, true)
    expect(term.options.cursorBlink).toBe(false)
    setEngaged(true)
    expect(term.options.cursorBlink).toBe(true)
  })

  it('detaches disposed terminals so later window changes never write their options', () => {
    const term = terminal(true)
    attachTerminalCursorBlinkSuspension(term)
    detachTerminalCursorBlinkSuspension(term)
    term.options.cursorBlink = true
    setEngaged(false)
    expect(term.options.cursorBlink).toBe(true)
  })
})

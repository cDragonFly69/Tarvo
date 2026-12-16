// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest'
import {
  anchorFloatingTerminalTriggerPosition,
  clampFloatingTerminalTriggerPosition,
  FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY,
  getDefaultFloatingTerminalTriggerCommittedPosition,
  getDefaultFloatingTerminalTriggerPosition,
  keepFloatingTerminalTriggerClear,
  persistFloatingTerminalTriggerPosition,
  readPersistedFloatingTerminalTriggerPosition
} from './floating-terminal-trigger-position'
import {
  RESET_FLOATING_TERMINAL_PANEL_LAYOUT_EVENT,
  resetFloatingTerminalPanelLayout
} from '../geometry/floating-terminal-panel-layout-reset'

const TRIGGER_SIZE = 40
const EDGE_GAP = 8

function setViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
}

beforeEach(() => {
  window.localStorage.clear()
  setViewport(1280, 900)
})

describe('floating terminal trigger default position', () => {
  it('docks the launcher tight to the bottom-right corner', () => {
    expect(getDefaultFloatingTerminalTriggerCommittedPosition()).toEqual({
      anchorX: 'right',
      anchorY: 'bottom',
      offsetX: EDGE_GAP,
      offsetY: EDGE_GAP
    })
    expect(getDefaultFloatingTerminalTriggerPosition()).toEqual({
      left: 1280 - TRIGGER_SIZE - EDGE_GAP,
      top: 900 - TRIGGER_SIZE - EDGE_GAP
    })
  })

  it('keeps the bottom-right corner default on narrow viewports too', () => {
    setViewport(390, 844)
    expect(getDefaultFloatingTerminalTriggerPosition()).toEqual({
      left: 390 - TRIGGER_SIZE - EDGE_GAP,
      top: 844 - TRIGGER_SIZE - EDGE_GAP
    })
  })

  it('anchors drags at the tight corner and clamps them inside the same margin', () => {
    const corner = getDefaultFloatingTerminalTriggerPosition()
    expect(anchorFloatingTerminalTriggerPosition(corner)).toEqual({
      anchorX: 'right',
      anchorY: 'bottom',
      offsetX: EDGE_GAP,
      offsetY: EDGE_GAP
    })
    expect(clampFloatingTerminalTriggerPosition({ left: 5000, top: 5000 })).toEqual({
      left: 1280 - TRIGGER_SIZE - EDGE_GAP,
      top: 900 - TRIGGER_SIZE - EDGE_GAP
    })
    expect(clampFloatingTerminalTriggerPosition({ left: -100, top: -100 })).toEqual({
      left: EDGE_GAP,
      top: 36
    })
  })

  it('lifts the launcher above a bottom status bar instead of covering it', () => {
    setViewport(1000, 800)
    const statusBar = {
      left: 700,
      top: 755,
      right: 1000,
      bottom: 800,
      paneBottom: 800
    }
    const shown = keepFloatingTerminalTriggerClear(getDefaultFloatingTerminalTriggerPosition(), [
      statusBar
    ])
    expect(shown).toEqual({
      left: 1000 - TRIGGER_SIZE - EDGE_GAP,
      top: statusBar.top - EDGE_GAP - TRIGGER_SIZE
    })
    expect(shown.top + TRIGGER_SIZE).toBeLessThan(statusBar.top)
  })
})

describe('floating terminal trigger reset', () => {
  it('clears a dragged position and notifies mounted launchers to return to the default corner', () => {
    persistFloatingTerminalTriggerPosition({ left: 240, top: 320 })
    expect(
      window.localStorage.getItem(FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY)
    ).not.toBeNull()
    expect(readPersistedFloatingTerminalTriggerPosition()).toEqual({ left: 240, top: 320 })

    let resets = 0
    const onReset = (): void => {
      resets += 1
    }
    window.addEventListener(RESET_FLOATING_TERMINAL_PANEL_LAYOUT_EVENT, onReset)
    resetFloatingTerminalPanelLayout()
    window.removeEventListener(RESET_FLOATING_TERMINAL_PANEL_LAYOUT_EVENT, onReset)

    expect(readPersistedFloatingTerminalTriggerPosition()).toBeNull()
    expect(resets).toBe(1)
  })
})

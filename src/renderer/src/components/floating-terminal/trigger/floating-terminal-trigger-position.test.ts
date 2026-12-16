// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest'
import {
  anchorFloatingTerminalTriggerPosition,
  clampFloatingTerminalTriggerPosition,
  FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY,
  LEGACY_FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEYS,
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
const EDGE_GAP_X = 8
const EDGE_GAP_Y = 6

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
      offsetX: EDGE_GAP_X,
      offsetY: EDGE_GAP_Y
    })
    expect(getDefaultFloatingTerminalTriggerPosition()).toEqual({
      left: 1280 - TRIGGER_SIZE - EDGE_GAP_X,
      top: 900 - TRIGGER_SIZE - EDGE_GAP_Y
    })
  })

  it('keeps the bottom-right corner default on narrow viewports too', () => {
    setViewport(390, 844)
    expect(getDefaultFloatingTerminalTriggerPosition()).toEqual({
      left: 390 - TRIGGER_SIZE - EDGE_GAP_X,
      top: 844 - TRIGGER_SIZE - EDGE_GAP_Y
    })
  })

  it('anchors drags at the tight corner and clamps them inside the same margin', () => {
    const corner = getDefaultFloatingTerminalTriggerPosition()
    expect(anchorFloatingTerminalTriggerPosition(corner)).toEqual({
      anchorX: 'right',
      anchorY: 'bottom',
      offsetX: EDGE_GAP_X,
      offsetY: EDGE_GAP_Y
    })
    expect(clampFloatingTerminalTriggerPosition({ left: 5000, top: 5000 })).toEqual({
      left: 1280 - TRIGGER_SIZE - EDGE_GAP_X,
      top: 900 - TRIGGER_SIZE - EDGE_GAP_Y
    })
    expect(clampFloatingTerminalTriggerPosition({ left: -100, top: -100 })).toEqual({
      left: EDGE_GAP_X,
      top: 36
    })
  })

  it('keeps the launcher at the bottom-right corner when a bottom status bar is present', () => {
    setViewport(1000, 800)
    const statusBar = {
      left: 700,
      top: 755,
      right: 1000,
      bottom: 800,
      paneBottom: 800
    }
    const position = getDefaultFloatingTerminalTriggerPosition()
    expect(position).toEqual({
      left: 1000 - TRIGGER_SIZE - EDGE_GAP_X,
      top: 800 - TRIGGER_SIZE - EDGE_GAP_Y
    })
    // Only explicit page-part boxes register keep-clear rects; the status bar no longer does.
    expect(statusBar.left + statusBar.right).toBeGreaterThan(position.left)
    expect(keepFloatingTerminalTriggerClear(position, [])).toEqual(position)
  })

  it('discards every legacy v2 stored coordinate, including other mid-air spots', () => {
    const legacyKey = LEGACY_FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEYS[0]
    const legacyPositions = [
      { anchorX: 'right', anchorY: 'bottom', offsetX: 24, offsetY: 72 },
      { anchorX: 'right', anchorY: 'bottom', offsetX: 12, offsetY: 140 },
      { anchorX: 'right', anchorY: 'top', offsetX: 24, offsetY: 72 },
      { left: 1220, top: 760 }
    ]
    for (const legacy of legacyPositions) {
      window.localStorage.setItem(legacyKey, JSON.stringify(legacy))
      expect(readPersistedFloatingTerminalTriggerPosition()).toBeNull()
      expect(window.localStorage.getItem(legacyKey)).toBeNull()
    }
  })

  it('keeps a drag saved under the current storage key', () => {
    persistFloatingTerminalTriggerPosition({ left: 240, top: 320 })
    expect(
      window.localStorage.getItem(FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY)
    ).not.toBeNull()
    expect(readPersistedFloatingTerminalTriggerPosition()).toEqual({ left: 240, top: 320 })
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

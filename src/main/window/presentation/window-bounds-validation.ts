import { screen } from 'electron'
import {
  rustClampWindowRectToDisplay,
  rustRectHasVisibleAreaOnAnyDisplay,
  rustResolveWindowBounds,
  rustValidatePersistedWindowBounds,
  type DisplayWorkArea,
  type PersistedWindowBoundsDecision,
  type ResolvedWindowBounds,
  type WindowRect,
  type WindowSize
} from './rust-window-bounds-client'

export type {
  DisplayWorkArea,
  PersistedWindowBoundsDecision,
  ResolvedWindowBounds,
  WindowRect,
  WindowSize
}

/** Require meaningful work-area overlap on a current display so removed monitors, dock coverage or one-pixel slivers cannot strand the titlebar. */
export function rectHasVisibleAreaOnAnyDisplay(
  rect: WindowRect,
  minVisibleWidth: number,
  minVisibleHeight: number
): boolean {
  let displays: DisplayWorkArea[]
  try {
    displays = screen.getAllDisplays().map((display) => display.workArea)
  } catch (err) {
    console.warn('[window] screen.getAllDisplays() threw; treating bounds as off-screen', err)
    return false
  }
  return rustRectHasVisibleAreaOnAnyDisplay(rect, minVisibleWidth, minVisibleHeight, displays)
}

export function clampWindowRectToDisplay(
  rect: WindowRect,
  minWidth: number,
  minHeight: number
): { clampedRect: WindowRect; clamped: boolean } {
  let displays: DisplayWorkArea[] = []
  try {
    displays = screen.getAllDisplays().map((display) => display.workArea)
  } catch {
    displays = []
  }
  return rustClampWindowRectToDisplay(rect, minWidth, minHeight, displays)
}

export function validatePersistedWindowBounds(
  bounds: WindowRect,
  minWidth: number,
  minHeight: number,
  strictAboveMin = true
): PersistedWindowBoundsDecision {
  return rustValidatePersistedWindowBounds(bounds, minWidth, minHeight, strictAboveMin)
}

export function resolveMainWindowStartupBounds(args: {
  savedBounds: WindowRect | null | undefined
  minWidth: number
  minHeight: number
  strictAboveMin?: boolean
  defaultSize?: WindowSize | null
  clampToDisplay?: boolean
}): ResolvedWindowBounds {
  let displays: DisplayWorkArea[] = []
  let primaryWorkArea: DisplayWorkArea | null = null
  try {
    displays = screen.getAllDisplays().map((display) => display.workArea)
    primaryWorkArea = screen.getPrimaryDisplay().workArea
  } catch {
    displays = []
    primaryWorkArea = null
  }
  return rustResolveWindowBounds({
    savedBounds: args.savedBounds,
    displays,
    primaryWorkArea,
    minWidth: args.minWidth,
    minHeight: args.minHeight,
    strictAboveMin: args.strictAboveMin ?? true,
    defaultSize: args.defaultSize ?? null,
    clampToDisplay: args.clampToDisplay ?? false
  })
}

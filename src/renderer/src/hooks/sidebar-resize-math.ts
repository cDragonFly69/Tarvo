import type React from 'react'

export type UseSidebarResizeOptions<T extends HTMLElement> = {
  isOpen: boolean
  width: number
  minWidth: number
  maxWidth: number
  deltaSign: 1 | -1
  renderedExtraWidth?: number
  setWidth: (width: number) => void
  onDraftWidthChange?: (width: number) => void
  axis?: 'x' | 'y'
  measureStartSize?: (container: T) => number
  measureMaxSize?: (container: T) => number
  applyRenderedSize?: (container: T, size: number) => void
  onResizeEnd?: (movedTo: number | null) => void
  collapseThreshold?: number
  expandThreshold?: number
  onCollapse?: () => void
  onExpand?: () => void
  preserveWidthOnCollapsedExpand?: boolean
}

export type UseSidebarResizeResult<T extends HTMLElement> = {
  containerRef: React.RefObject<T | null>
  isResizing: boolean
  isSnapTransitioning: boolean
  onResizeStart: (event: React.MouseEvent) => void
}

export type SidebarResizeGestureState = {
  active: boolean
  startedOpen: boolean
  open: boolean
  startX: number
  startWidth: number
  draftWidth: number
  lastRawWidth: number
  measuredMaxWidth: number | null
  frameId: number | null
  snapTimerId: number | null
  snapping: boolean
  overlay: HTMLDivElement | null
}

export function createSidebarResizeGestureState(
  isOpen: boolean,
  width: number
): SidebarResizeGestureState {
  return {
    active: false,
    startedOpen: isOpen,
    open: isOpen,
    startX: 0,
    startWidth: width,
    draftWidth: width,
    lastRawWidth: width,
    measuredMaxWidth: null,
    frameId: null,
    snapTimerId: null,
    snapping: false,
    overlay: null
  }
}

export function clampSidebarResizeWidth(width: number, minWidth: number, maxWidth: number): number {
  return Math.min(maxWidth, Math.max(minWidth, width))
}

export function getRenderedSidebarWidthCssValue(
  isOpen: boolean,
  width: number,
  renderedExtraWidth: number
): string {
  return isOpen ? `${width + renderedExtraWidth}px` : '0px'
}

export function getNextSidebarResizeWidth({
  clientX,
  startX,
  startWidth,
  deltaSign,
  minWidth,
  maxWidth
}: {
  clientX: number
  startX: number
  startWidth: number
  deltaSign: 1 | -1
  minWidth: number
  maxWidth: number
}): number {
  const delta = (clientX - startX) * deltaSign
  return clampSidebarResizeWidth(startWidth + delta, minWidth, maxWidth)
}

export type SidebarResizeStepInput = {
  rawWidth: number
  isCurrentlyOpen: boolean
  minWidth: number
  maxWidth: number
  collapseThreshold?: number
  expandThreshold?: number
  supportsSeamlessReexpand: boolean
}

export type SidebarResizeStepResult = {
  nextOpen: boolean
  nextWidth: number
  /** True when legacy collapse (without seamless re-expand) should immediately end the drag. */
  terminateDrag: boolean
}

export function resolveSidebarResizeStep({
  rawWidth,
  isCurrentlyOpen,
  minWidth,
  maxWidth,
  collapseThreshold,
  expandThreshold,
  supportsSeamlessReexpand
}: SidebarResizeStepInput): SidebarResizeStepResult {
  if (collapseThreshold !== undefined) {
    const effectiveExpandThreshold = expandThreshold ?? collapseThreshold

    if (isCurrentlyOpen && rawWidth < collapseThreshold) {
      return {
        nextOpen: false,
        nextWidth: 0,
        terminateDrag: !supportsSeamlessReexpand
      }
    }

    if (!isCurrentlyOpen) {
      if (supportsSeamlessReexpand && rawWidth >= effectiveExpandThreshold) {
        return {
          nextOpen: true,
          nextWidth: clampSidebarResizeWidth(rawWidth, minWidth, maxWidth),
          terminateDrag: false
        }
      }
      return {
        nextOpen: false,
        nextWidth: 0,
        terminateDrag: false
      }
    }
  }

  return {
    nextOpen: isCurrentlyOpen,
    nextWidth: clampSidebarResizeWidth(rawWidth, minWidth, maxWidth),
    terminateDrag: false
  }
}

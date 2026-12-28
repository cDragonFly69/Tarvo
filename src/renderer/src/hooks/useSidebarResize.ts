import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  createSidebarResizeGestureState,
  getRenderedSidebarWidthCssValue,
  resolveSidebarResizeStep,
  type UseSidebarResizeOptions,
  type UseSidebarResizeResult
} from './sidebar-resize-math'
import { lockSidebarResizeDocument, unlockSidebarResizeDocument } from './sidebar-resize-overlay'

export {
  clampSidebarResizeWidth,
  getNextSidebarResizeWidth,
  getRenderedSidebarWidthCssValue,
  resolveSidebarResizeStep,
  type SidebarResizeStepInput,
  type SidebarResizeStepResult
} from './sidebar-resize-math'

const SNAP_TRANSITION_DURATION_MS = 160

export function useSidebarResize<T extends HTMLElement>({
  isOpen,
  width,
  minWidth,
  maxWidth,
  deltaSign,
  renderedExtraWidth = 0,
  setWidth,
  onDraftWidthChange,
  axis = 'x',
  measureStartSize,
  measureMaxSize,
  applyRenderedSize,
  onResizeEnd,
  collapseThreshold,
  expandThreshold,
  onCollapse,
  onExpand,
  preserveWidthOnCollapsedExpand = false
}: UseSidebarResizeOptions<T>): UseSidebarResizeResult<T> {
  const containerRef = useRef<T | null>(null)
  const gestureRef = useRef(createSidebarResizeGestureState(isOpen, width))
  const [isResizing, setIsResizing] = useState(false)
  const [isSnapTransitioning, setIsSnapTransitioning] = useState(false)

  const cancelPendingFrame = useCallback(() => {
    const g = gestureRef.current
    if (g.frameId !== null) {
      cancelAnimationFrame(g.frameId)
      g.frameId = null
    }
  }, [])

  const clearSnapTransition = useCallback(() => {
    const g = gestureRef.current
    if (g.snapTimerId !== null) {
      window.clearTimeout(g.snapTimerId)
      g.snapTimerId = null
    }
    if (g.snapping) {
      g.snapping = false
      setIsSnapTransitioning(false)
    }
  }, [])

  const triggerSnapTransition = useCallback(() => {
    const g = gestureRef.current
    if (g.snapTimerId !== null) {
      window.clearTimeout(g.snapTimerId)
    }
    g.snapping = true
    setIsSnapTransitioning(true)
    g.snapTimerId = window.setTimeout(() => {
      g.snapTimerId = null
      g.snapping = false
      setIsSnapTransitioning(false)
    }, SNAP_TRANSITION_DURATION_MS)
  }, [])

  const resetDocumentStyles = useCallback(() => {
    gestureRef.current.overlay = unlockSidebarResizeDocument(gestureRef.current.overlay)
  }, [])

  const applyRenderedWidth = useCallback(
    (nextWidth: number, open: boolean = isOpen) => {
      const container = containerRef.current
      if (!container) {
        return
      }
      if (applyRenderedSize) {
        applyRenderedSize(container, nextWidth)
        return
      }
      // Keep live drag width out of React props so unrelated renders cannot reset it to the persisted width.
      container.style.width = getRenderedSidebarWidthCssValue(open, nextWidth, renderedExtraWidth)
    },
    [applyRenderedSize, isOpen, renderedExtraWidth]
  )

  useLayoutEffect(() => {
    if (gestureRef.current.active) {
      return
    }
    gestureRef.current.draftWidth = width
    applyRenderedWidth(width, isOpen)
    onDraftWidthChange?.(width)
  }, [applyRenderedWidth, isOpen, onDraftWidthChange, width])

  const stopResize = useCallback(() => {
    const g = gestureRef.current
    if (!g.active) {
      return
    }
    g.active = false
    setIsResizing(false)
    clearSnapTransition()
    cancelPendingFrame()
    resetDocumentStyles()

    if (!g.open) {
      applyRenderedWidth(0, false)
      onResizeEnd?.(null)
      return
    }

    if (preserveWidthOnCollapsedExpand && !g.startedOpen && g.lastRawWidth <= minWidth) {
      g.draftWidth = width
      applyRenderedWidth(width, true)
      onDraftWidthChange?.(width)
      onResizeEnd?.(null)
      return
    }

    // A press without movement (or a double-click) must not save the measured start size.
    const moved = !g.startedOpen || g.draftWidth !== g.startWidth
    const finalWidth = moved ? g.draftWidth : width
    applyRenderedWidth(finalWidth, true)
    onDraftWidthChange?.(finalWidth)
    onResizeEnd?.(moved ? finalWidth : null)
    if (finalWidth !== width) {
      setWidth(finalWidth)
    }
  }, [
    applyRenderedWidth,
    cancelPendingFrame,
    clearSnapTransition,
    minWidth,
    onDraftWidthChange,
    onResizeEnd,
    preserveWidthOnCollapsedExpand,
    resetDocumentStyles,
    setWidth,
    width
  ])

  const handleMouseMove = useCallback(
    (event: MouseEvent) => {
      const g = gestureRef.current
      if (!g.active) {
        return
      }

      if (!g.overlay) {
        g.overlay = lockSidebarResizeDocument(axis === 'y' ? 'row-resize' : 'col-resize', null)
      }

      const clientPos = axis === 'y' ? event.clientY : event.clientX
      const rawWidth = g.startWidth + (clientPos - g.startX) * deltaSign
      g.lastRawWidth = rawWidth

      const step = resolveSidebarResizeStep({
        rawWidth,
        isCurrentlyOpen: g.open,
        minWidth,
        maxWidth: g.measuredMaxWidth ?? maxWidth,
        collapseThreshold: onCollapse ? collapseThreshold : undefined,
        expandThreshold,
        supportsSeamlessReexpand: Boolean(onExpand)
      })

      if (step.terminateDrag) {
        g.active = false
        setIsResizing(false)
        clearSnapTransition()
        cancelPendingFrame()
        resetDocumentStyles()
        g.draftWidth = g.startWidth
        onCollapse?.()
        return
      }

      if (step.nextOpen !== g.open) {
        g.open = step.nextOpen
        cancelPendingFrame()
        triggerSnapTransition()
        if (step.nextOpen) {
          g.draftWidth = step.nextWidth
          applyRenderedWidth(step.nextWidth, true)
          onDraftWidthChange?.(step.nextWidth)
          onExpand?.()
        } else {
          applyRenderedWidth(0, false)
          onCollapse?.()
        }
        return
      }

      if (!step.nextOpen) {
        return
      }
      if (step.nextWidth > minWidth && g.snapping) {
        clearSnapTransition()
      }
      if (step.nextWidth === g.draftWidth) {
        return
      }

      g.draftWidth = step.nextWidth
      if (g.frameId !== null) {
        return
      }
      g.frameId = window.requestAnimationFrame(() => {
        g.frameId = null
        if (!g.open) {
          return
        }
        applyRenderedWidth(g.draftWidth, true)
        onDraftWidthChange?.(g.draftWidth)
      })
    },
    [
      applyRenderedWidth,
      axis,
      cancelPendingFrame,
      clearSnapTransition,
      collapseThreshold,
      deltaSign,
      expandThreshold,
      maxWidth,
      minWidth,
      onCollapse,
      onDraftWidthChange,
      onExpand,
      resetDocumentStyles,
      triggerSnapTransition
    ]
  )

  const dragHandlersRef = useRef({ move: handleMouseMove, stop: stopResize })
  useLayoutEffect(() => {
    dragHandlersRef.current = { move: handleMouseMove, stop: stopResize }
  })

  useEffect(() => {
    const gesture = gestureRef.current
    const onWindowMouseMove = (event: MouseEvent): void => dragHandlersRef.current.move(event)
    const onWindowStop = (): void => dragHandlersRef.current.stop()
    window.addEventListener('mousemove', onWindowMouseMove)
    window.addEventListener('mouseup', onWindowStop)
    window.addEventListener('blur', onWindowStop)

    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove)
      window.removeEventListener('mouseup', onWindowStop)
      window.removeEventListener('blur', onWindowStop)
      cancelPendingFrame()
      if (gesture.snapTimerId !== null) {
        window.clearTimeout(gesture.snapTimerId)
        gesture.snapTimerId = null
      }
      gesture.active = false
      gesture.snapping = false
      resetDocumentStyles()
    }
  }, [cancelPendingFrame, resetDocumentStyles])

  const onResizeStart = useCallback(
    (event: React.MouseEvent) => {
      if (event.button !== 0) {
        return
      }
      event.preventDefault()
      const container = containerRef.current
      const startWidth = isOpen
        ? container && measureStartSize
          ? measureStartSize(container)
          : width
        : 0
      const cursor = axis === 'y' ? 'row-resize' : 'col-resize'
      const g = gestureRef.current
      g.active = true
      g.startedOpen = isOpen
      g.open = isOpen
      g.measuredMaxWidth = container && measureMaxSize ? measureMaxSize(container) : null
      g.startX = axis === 'y' ? event.clientY : event.clientX
      g.startWidth = startWidth
      g.draftWidth = startWidth
      g.lastRawWidth = startWidth
      setIsResizing(true)
      clearSnapTransition()
      if (isOpen) {
        onDraftWidthChange?.(startWidth)
      }
      document.body.style.cursor = cursor
      document.body.style.userSelect = 'none'
    },
    [axis, clearSnapTransition, isOpen, measureMaxSize, measureStartSize, onDraftWidthChange, width]
  )

  return { containerRef, isResizing, isSnapTransitioning, onResizeStart }
}

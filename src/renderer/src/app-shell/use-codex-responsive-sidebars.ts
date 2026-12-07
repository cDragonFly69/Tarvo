import { useEffect, useRef } from 'react'
import { useAppStore } from '@/store/index'
import {
  RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA,
  RIGHT_SIDEBAR_MIN_WIDTH,
  RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH
} from '@/components/right-sidebar/layout/right-sidebar-width'

const APP_RAIL_WIDTH = 52
const LEFT_SIDEBAR_MIN_WIDTH = 220
const MIN_CENTER_WITH_LEFT_ONLY = 360
const REEXPAND_HYSTERESIS_PX = 24

/**
 * Mirrors Codex desktop's two-stage responsive sidebar collapse & re-expand:
 * shrinking collapses the right sidebar first, then the left sidebar; widening
 * restores only sidebars that were auto-collapsed (never overriding manual closes).
 */
export function useCodexResponsiveSidebars(): void {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const autoCollapsedLeftRef = useRef(false)
  const autoCollapsedRightRef = useRef(false)
  const programmaticRef = useRef(false)
  const prevWindowWidthRef = useRef(typeof window !== 'undefined' ? window.innerWidth : 1440)

  // Clear auto-collapse flags whenever the user manually toggles either sidebar.
  useEffect(() => {
    if (!programmaticRef.current) {
      autoCollapsedLeftRef.current = false
    }
  }, [sidebarOpen])

  useEffect(() => {
    if (!programmaticRef.current) {
      autoCollapsedRightRef.current = false
    }
  }, [rightSidebarOpen])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const runProgrammatic = (fn: () => void): void => {
      programmaticRef.current = true
      fn()
      queueMicrotask(() => {
        programmaticRef.current = false
      })
    }

    let rafId: number | null = null
    let resizeIdleTimer: number | null = null

    const applyResize = (): void => {
      const width = window.innerWidth
      const prevWidth = prevWindowWidthRef.current
      prevWindowWidthRef.current = width
      if (width === prevWidth) {
        return
      }

      const state = useAppStore.getState()
      const leftW = Math.max(LEFT_SIDEBAR_MIN_WIDTH, state.sidebarWidth)
      const rightExtra =
        state.activityBarPosition === 'side' ? RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH : 0
      const rightMinTotal =
        APP_RAIL_WIDTH +
        (state.sidebarOpen ? leftW : 0) +
        RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA +
        RIGHT_SIDEBAR_MIN_WIDTH +
        rightExtra
      const leftMinTotal = APP_RAIL_WIDTH + LEFT_SIDEBAR_MIN_WIDTH + MIN_CENTER_WITH_LEFT_ONLY

      if (width < prevWidth) {
        // Stage 1: collapse right sidebar first when center pane runs out of room.
        if (state.rightSidebarOpen && width < rightMinTotal) {
          autoCollapsedRightRef.current = true
          runProgrammatic(() => state.setRightSidebarOpen(false))
        }
        // Stage 2: collapse left sidebar when the window narrows further.
        if (state.sidebarOpen && width < leftMinTotal) {
          autoCollapsedLeftRef.current = true
          runProgrammatic(() => state.setSidebarOpen(false))
        }
        return
      }

      // Widening: restore left sidebar first, then right sidebar (with hysteresis).
      let effectiveLeftOpen = state.sidebarOpen
      if (
        autoCollapsedLeftRef.current &&
        !state.sidebarOpen &&
        width >= leftMinTotal + REEXPAND_HYSTERESIS_PX
      ) {
        autoCollapsedLeftRef.current = false
        effectiveLeftOpen = true
        runProgrammatic(() => state.setSidebarOpen(true))
      }

      const rightReexpandTotal =
        APP_RAIL_WIDTH +
        (effectiveLeftOpen ? leftW : 0) +
        RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA +
        RIGHT_SIDEBAR_MIN_WIDTH +
        rightExtra +
        REEXPAND_HYSTERESIS_PX

      if (autoCollapsedRightRef.current && !state.rightSidebarOpen && width >= rightReexpandTotal) {
        autoCollapsedRightRef.current = false
        runProgrammatic(() => state.setRightSidebarOpen(true))
      }
    }

    const handleResize = (): void => {
      document.documentElement.setAttribute('data-window-resizing', '')
      if (resizeIdleTimer !== null) {
        window.clearTimeout(resizeIdleTimer)
      }
      resizeIdleTimer = window.setTimeout(() => {
        resizeIdleTimer = null
        document.documentElement.removeAttribute('data-window-resizing')
      }, 140)
      if (rafId !== null) {
        return
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        applyResize()
      })
    }

    window.addEventListener('resize', handleResize, { passive: true })
    return () => {
      window.removeEventListener('resize', handleResize)
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
      }
      if (resizeIdleTimer !== null) {
        window.clearTimeout(resizeIdleTimer)
      }
      document.documentElement.removeAttribute('data-window-resizing')
    }
  }, [])
}

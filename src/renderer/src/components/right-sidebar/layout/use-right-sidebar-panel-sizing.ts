import { useCallback } from 'react'
import { useAppStore } from '@/store/index'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import {
  RIGHT_SIDEBAR_COLLAPSE_THRESHOLD,
  RIGHT_SIDEBAR_DEFAULT_WIDTH,
  RIGHT_SIDEBAR_EXPAND_THRESHOLD,
  RIGHT_SIDEBAR_MIN_WIDTH,
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth
} from './right-sidebar-width'
import { useWindowWidth } from './use-window-width'

export function useRightSidebarPanelSizing({
  rightSidebarOpen,
  activityBarSideWidth
}: {
  rightSidebarOpen: boolean
  activityBarSideWidth: number
}): {
  containerRef: React.RefObject<HTMLDivElement | null>
  isResizing: boolean
  isSnapTransitioning: boolean
  renderedRightSidebarWidth: number
  onResizeStart: (event: React.MouseEvent) => void
  handleResetWidth: () => void
} {
  const userRightSidebarWidth = useAppStore((s) => s.rightSidebarWidth)
  // `tavro plugin shot --width` sizes the panel for one capture without touching the saved width.
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const setRightSidebarWidth = useAppStore((s) => s.setRightSidebarWidth)
  const setRightSidebarOpen = useAppStore((s) => s.setRightSidebarOpen)

  const windowWidth = useWindowWidth()
  const maxWidth = computeMaxRightSidebarPanelWidth(windowWidth, activityBarSideWidth)
  const renderedRightSidebarWidth = clampRightSidebarPanelWidth(
    captureWidth ?? userRightSidebarWidth,
    windowWidth,
    activityBarSideWidth
  )

  const handleCollapse = useCallback(() => setRightSidebarOpen(false), [setRightSidebarOpen])
  const handleExpand = useCallback(() => setRightSidebarOpen(true), [setRightSidebarOpen])
  const handleResetWidth = useCallback(
    () => setRightSidebarWidth(RIGHT_SIDEBAR_DEFAULT_WIDTH),
    [setRightSidebarWidth]
  )

  const { containerRef, isResizing, isSnapTransitioning, onResizeStart } =
    useSidebarResize<HTMLDivElement>({
      isOpen: rightSidebarOpen,
      width: renderedRightSidebarWidth,
      minWidth: RIGHT_SIDEBAR_MIN_WIDTH,
      maxWidth,
      deltaSign: -1,
      renderedExtraWidth: activityBarSideWidth,
      setWidth: setRightSidebarWidth,
      collapseThreshold: RIGHT_SIDEBAR_COLLAPSE_THRESHOLD,
      expandThreshold: RIGHT_SIDEBAR_EXPAND_THRESHOLD,
      onCollapse: handleCollapse,
      onExpand: handleExpand,
      preserveWidthOnCollapsedExpand: true
    })

  return {
    containerRef,
    isResizing,
    isSnapTransitioning,
    renderedRightSidebarWidth,
    onResizeStart,
    handleResetWidth
  }
}

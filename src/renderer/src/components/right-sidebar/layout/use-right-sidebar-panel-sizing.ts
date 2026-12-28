import { useCallback, useState } from 'react'
import { useAppStore } from '@/store/index'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import type { ActiveRightSidebarTab } from '../../../../../shared/ui-chrome/ui-chrome-types'
import {
  RIGHT_SIDEBAR_COLLAPSE_THRESHOLD,
  RIGHT_SIDEBAR_DEFAULT_WIDTH,
  RIGHT_SIDEBAR_EXPAND_THRESHOLD,
  RIGHT_SIDEBAR_MIN_WIDTH,
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth,
  getDefaultNetworkPanelWidth
} from './right-sidebar-width'
import { useWindowWidth } from './use-window-width'

export function useRightSidebarPanelSizing({
  rightSidebarOpen,
  effectiveTab,
  isBotPage,
  activityBarSideWidth
}: {
  rightSidebarOpen: boolean
  effectiveTab: ActiveRightSidebarTab | null
  isBotPage: boolean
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
  const [botPanelWidth, setBotPanelWidth] = useState<number | null>(null)
  const [networkPanelWidth, setNetworkPanelWidth] = useState<number | null>(null)

  const windowWidth = useWindowWidth()
  const botPanel = isBotPage && effectiveTab === 'bot-activity'
  const defaultBotWidth = Math.min(
    420,
    Math.max(368, windowWidth === null ? 420 : Math.round(windowWidth * 0.29))
  )
  const defaultNetworkWidth = getDefaultNetworkPanelWidth(windowWidth, activityBarSideWidth)
  const panel = botPanel
    ? {
        width: botPanelWidth ?? defaultBotWidth,
        defaultWidth: defaultBotWidth,
        setWidth: setBotPanelWidth
      }
    : effectiveTab === 'network'
      ? {
          width: networkPanelWidth ?? defaultNetworkWidth,
          defaultWidth: defaultNetworkWidth,
          setWidth: setNetworkPanelWidth
        }
      : {
          width: userRightSidebarWidth,
          defaultWidth: RIGHT_SIDEBAR_DEFAULT_WIDTH,
          setWidth: setRightSidebarWidth
        }

  const { setWidth: setPanelWidth, defaultWidth: defaultPanelWidth } = panel
  const maxWidth = computeMaxRightSidebarPanelWidth(windowWidth, activityBarSideWidth)
  const renderedRightSidebarWidth = clampRightSidebarPanelWidth(
    captureWidth ?? panel.width,
    windowWidth,
    activityBarSideWidth
  )

  const handleCollapse = useCallback(() => setRightSidebarOpen(false), [setRightSidebarOpen])
  const handleExpand = useCallback(() => setRightSidebarOpen(true), [setRightSidebarOpen])
  const handleResetWidth = useCallback(
    () => setPanelWidth(defaultPanelWidth),
    [defaultPanelWidth, setPanelWidth]
  )

  const { containerRef, isResizing, isSnapTransitioning, onResizeStart } =
    useSidebarResize<HTMLDivElement>({
      isOpen: rightSidebarOpen,
      width: renderedRightSidebarWidth,
      minWidth: RIGHT_SIDEBAR_MIN_WIDTH,
      maxWidth,
      deltaSign: -1,
      renderedExtraWidth: activityBarSideWidth,
      setWidth: setPanelWidth,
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

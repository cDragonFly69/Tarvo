export const RIGHT_SIDEBAR_MIN_WIDTH = 300
export const RIGHT_SIDEBAR_DEFAULT_WIDTH = 300
/** Dragging the panel narrower than half its minimum width auto-collapses it in the same gesture. */
export const RIGHT_SIDEBAR_COLLAPSE_THRESHOLD = RIGHT_SIDEBAR_MIN_WIDTH * 0.5
/** Hysteresis deadband prevents flicker when hovering near the halfway collapse/expand boundary. */
export const RIGHT_SIDEBAR_EXPAND_HYSTERESIS_PX = 12
export const RIGHT_SIDEBAR_EXPAND_THRESHOLD =
  RIGHT_SIDEBAR_COLLAPSE_THRESHOLD + RIGHT_SIDEBAR_EXPAND_HYSTERESIS_PX
export const RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA = 360
export const RIGHT_SIDEBAR_ABSOLUTE_FALLBACK_MAX_WIDTH = 2000
/** The activity bar beside the panel when it sits on the side. */
export const RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH = 40
const APP_RAIL_WIDTH = 52
const NETWORK_PANEL_DEFAULT_WIDTH = 360

export function getDefaultNetworkPanelWidth(
  windowWidth: number | null,
  renderedExtraWidth: number
): number {
  if (windowWidth === null) {
    return NETWORK_PANEL_DEFAULT_WIDTH
  }
  const available = Math.floor(windowWidth / 3) - renderedExtraWidth
  return Math.max(RIGHT_SIDEBAR_MIN_WIDTH, Math.min(NETWORK_PANEL_DEFAULT_WIDTH, available))
}

export function computeMaxRightSidebarPanelWidth(
  windowWidth: number | null | undefined,
  renderedExtraWidth: number
): number {
  if (typeof windowWidth !== 'number' || !Number.isFinite(windowWidth)) {
    return RIGHT_SIDEBAR_ABSOLUTE_FALLBACK_MAX_WIDTH
  }

  return Math.max(
    RIGHT_SIDEBAR_MIN_WIDTH,
    windowWidth - RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA - renderedExtraWidth
  )
}

export function clampRightSidebarPanelWidth(
  width: number,
  windowWidth: number | null | undefined,
  renderedExtraWidth: number
): number {
  return Math.min(
    computeMaxRightSidebarPanelWidth(windowWidth, renderedExtraWidth),
    Math.max(RIGHT_SIDEBAR_MIN_WIDTH, width)
  )
}

export function shouldAutoCollapseRightSidebar({
  windowWidth,
  leftSidebarOpen,
  leftSidebarWidth,
  renderedExtraWidth
}: {
  windowWidth: number | null | undefined
  leftSidebarOpen: boolean
  leftSidebarWidth: number
  renderedExtraWidth: number
}): boolean {
  if (typeof windowWidth !== 'number' || !Number.isFinite(windowWidth)) {
    return false
  }
  const minTotalWidth =
    APP_RAIL_WIDTH +
    (leftSidebarOpen ? leftSidebarWidth : 0) +
    RIGHT_SIDEBAR_MIN_NON_SIDEBAR_AREA +
    RIGHT_SIDEBAR_MIN_WIDTH +
    renderedExtraWidth
  return windowWidth < minTotalWidth
}

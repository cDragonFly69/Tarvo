import {
  isPairedWebClientWindow,
  canUseLinuxTilingWindowMode,
  resolveDesktopWindowChromeMetrics
} from '@/app-shell/chrome/desktop-window-chrome'

export const isMac = navigator.userAgent.includes('Mac')
const isWindows = !isMac && navigator.userAgent.includes('Windows')
export const shortcutPlatform: NodeJS.Platform = isMac ? 'darwin' : isWindows ? 'win32' : 'linux'
// Custom chrome belongs to Windows/Linux desktops; paired browser tabs need no window controls.
const windowChrome = {
  platform: shortcutPlatform,
  isWebClient: isPairedWebClientWindow()
}
const chromeMetrics = resolveDesktopWindowChromeMetrics(windowChrome)
export const hasCustomTitleBar = chromeMetrics.customTitleBar
export const hasWindowsNativeTitleBar = chromeMetrics.windowsNativeTitleBar
export const supportsLinuxTilingWindowMode = canUseLinuxTilingWindowMode(windowChrome)

// Offset surfaces by three 46px controls and their 36px titlebar on Linux; Windows uses the native overlay row.
export const WINDOW_CONTROLS_WIDTH = chromeMetrics.windowControlsWidth
export const WINDOW_CONTROLS_HEIGHT = chromeMetrics.windowControlsHeight

// Only macOS desktop windows need left-side traffic-light clearance.
export const hasMacTrafficLights = isMac && !isPairedWebClientWindow()
export const MAC_TRAFFIC_LIGHTS_WIDTH = hasMacTrafficLights ? '80px' : '0px'

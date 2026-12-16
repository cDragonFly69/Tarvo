export type DesktopWindowChromeInput = {
  platform: NodeJS.Platform
  isWebClient: boolean
}

export function isPairedWebClientWindow(): boolean {
  return (globalThis as { __TAVRO_WEB_CLIENT__?: boolean }).__TAVRO_WEB_CLIENT__ === true
}

export function isLocalWindowsDesktopClient(): boolean {
  return (
    !isPairedWebClientWindow() &&
    typeof navigator !== 'undefined' &&
    navigator.userAgent.includes('Windows')
  )
}

export function shouldRenderDesktopWindowChrome({
  platform,
  isWebClient
}: DesktopWindowChromeInput): boolean {
  return !isWebClient && (platform === 'win32' || platform === 'linux')
}

export function shouldRenderWindowsNativeTitleBar({
  platform,
  isWebClient
}: DesktopWindowChromeInput): boolean {
  return !isWebClient && platform === 'win32'
}

export type DesktopWindowChromeMetrics = {
  customTitleBar: boolean
  windowsNativeTitleBar: boolean
  windowControlsWidth: string
  windowControlsHeight: string
}

export function resolveDesktopWindowChromeMetrics(
  input: DesktopWindowChromeInput
): DesktopWindowChromeMetrics {
  const customTitleBar = shouldRenderDesktopWindowChrome(input)
  const windowsNativeTitleBar = shouldRenderWindowsNativeTitleBar(input)
  // Windows draws native caption buttons in its own 34px titlebar row, so app bars need no sidebar inset.
  const customControls = customTitleBar && !windowsNativeTitleBar
  return {
    customTitleBar,
    windowsNativeTitleBar,
    windowControlsWidth: customControls ? '138px' : '0px',
    windowControlsHeight: customControls ? '36px' : '0px'
  }
}

export function canUseLinuxTilingWindowMode(chrome: DesktopWindowChromeInput): boolean {
  return chrome.platform === 'linux' && shouldRenderDesktopWindowChrome(chrome)
}

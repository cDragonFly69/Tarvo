import type { App } from 'electron'
import productIdentity from '../../../shared/product/product-identity.json'

/**
 * Registers Tavro's scheme with Windows, which NSIS installs leave unregistered; macOS reads it from
 * Info.plist and Linux packages from the desktop entry. Only packaged desktop launches register,
 * so dev, test and serve runs never take over the machine's handler.
 */
export function registerTavroProtocolClient(
  app: Pick<
    App,
    | 'isPackaged'
    | 'isDefaultProtocolClient'
    | 'setAsDefaultProtocolClient'
    | 'removeAsDefaultProtocolClient'
  >,
  options: { platform: NodeJS.Platform; desktopLaunch: boolean }
): boolean {
  if (options.platform !== 'win32' || !app.isPackaged || !options.desktopLaunch) {
    return false
  }
  const { protocolScheme, legacyProtocolScheme } = productIdentity.compatibility
  try {
    // Older builds claimed Orca's links; Electron clears this only while Tavro is still the handler.
    app.removeAsDefaultProtocolClient(legacyProtocolScheme)
  } catch (error) {
    console.warn(`[protocol] Failed to release ${legacyProtocolScheme}:// links:`, error)
  }
  if (app.isDefaultProtocolClient(protocolScheme)) {
    return false
  }
  try {
    return app.setAsDefaultProtocolClient(protocolScheme)
  } catch (error) {
    console.warn(`[protocol] Failed to register ${protocolScheme}:// links:`, error)
    return false
  }
}

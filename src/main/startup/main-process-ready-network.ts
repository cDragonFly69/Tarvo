import { app, session } from 'electron'
import { applyElectronProxySettings } from '../network/proxy-settings'
import { installElectronProxyRequestGuard } from '../network/electron-proxy-request-guard'
import { handleElectronProxyLogin } from '../network/electron-proxy-credentials'
import { handleBrowserGuestLogin } from '../browser/guest-lifecycle/prompts/browser-http-auth-prompt'
import { getManagedNetwork } from '../network/managed/network-desktop'

export async function initializeReadyNetwork(): Promise<void> {
  const managedNetwork = getManagedNetwork()
  // The persisted mode is an explicit choice; fresh profiles already default to auto.
  try {
    await managedNetwork.start()
  } catch (error) {
    if (managedNetwork.protectionActive || managedNetwork.claudeProxyMode !== 'inherit') {
      throw error
    }
    console.warn('[managed-network] Local capture proxy could not start:', error)
  }
  installElectronProxyRequestGuard(session.defaultSession)
  if (managedNetwork.protectionActive) {
    // Enforce the saved route before any ready-time cloud/account services can access the default session.
    await applyElectronProxySettings({})
  }
  app.on('login', (event, webContents, details, authInfo, callback) => {
    handleElectronProxyLogin(
      event,
      webContents,
      details,
      authInfo,
      callback,
      session.defaultSession
    )
    handleBrowserGuestLogin(event, webContents, details, authInfo, callback)
  })
}

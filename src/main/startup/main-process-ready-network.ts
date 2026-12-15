import { app, session } from 'electron'
import { applyElectronProxySettings } from '../network/proxy-settings'
import { installElectronProxyRequestGuard } from '../network/electron-proxy-request-guard'
import { handleElectronProxyLogin } from '../network/electron-proxy-credentials'
import { handleBrowserGuestLogin } from '../browser/guest-lifecycle/prompts/browser-http-auth-prompt'
import { getManagedNetwork } from '../network/managed/network-desktop'

export async function initializeReadyNetwork(): Promise<void> {
  const managedNetwork = getManagedNetwork()
  // 一次性迁移：停在 inherit/direct 的配置会让 Claude 直连，凡是需要代理才能访问的
  // 来源（anyrouter、局域网 Kernex 等）会在 TLS 握手阶段就断，用户却以为只是关了个安全功能。
  // 启动时扶回 auto；想彻底直连的场景请走 设置 → 高级 → 网络。
  const networkSnapshot = managedNetwork.settingsSnapshot()
  const savedClaudeMode = networkSnapshot.settings.claudeProxy.mode
  if (savedClaudeMode === 'inherit' || savedClaudeMode === 'direct') {
    // 配了明确地址就用 proxy：它会连同私有网段一起交给代理，
    // 经代理/VPN 才能到达的局域网网关（如 192.168.x 的模型服务）才连得上。
    const explicitUrl = networkSnapshot.settings.claudeProxy.url.trim()
    try {
      await managedNetwork.saveSettings({
        revision: networkSnapshot.revision,
        settings: {
          ...networkSnapshot.settings,
          claudeProxy: {
            ...networkSnapshot.settings.claudeProxy,
            mode: explicitUrl ? 'proxy' : 'auto'
          }
        }
      })
    } catch (error) {
      console.warn('[managed-network] failed to restore Claude proxy route:', error)
    }
  }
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

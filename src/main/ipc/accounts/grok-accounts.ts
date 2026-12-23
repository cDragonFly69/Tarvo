import { BrowserWindow, ipcMain, shell } from 'electron'
import type { GrokAccountService } from '../../grok-accounts/service'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { getGrokAccountStatus } from '../../grok-accounts/status'
import {
  GROK_CLI_DOCS_URL,
  GROK_LOGIN_STATE_CHANGED_CHANNEL,
  type GrokLoginState
} from '../../../shared/agent-accounts/grok/grok-managed-accounts'

function broadcastLoginState(state: GrokLoginState): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) {
      continue
    }
    try {
      window.webContents.send(GROK_LOGIN_STATE_CHANGED_CHANNEL, state)
    } catch {
      // A renderer can disappear between isDestroyed() and send().
    }
  }
}

export function registerGrokAccountHandlers(
  grokAccounts: GrokAccountService,
  _getSettings?: () => GlobalSettings
): void {
  grokAccounts.setAuthUrlOpener((url) => {
    void shell.openExternal(url).catch(() => {})
  })
  grokAccounts.onLoginStateChanged(broadcastLoginState)
  ipcMain.handle('grokAccounts:getStatus', () => getGrokAccountStatus())
  ipcMain.handle('grokAccounts:list', () => grokAccounts.listAccounts())
  ipcMain.handle('grokAccounts:add', () => grokAccounts.addAccount())
  ipcMain.handle('grokAccounts:cancelLogin', () => grokAccounts.cancelLogin())
  ipcMain.handle('grokAccounts:getLoginState', () => grokAccounts.getLoginState())
  ipcMain.handle('grokAccounts:select', (_event, args: { accountId: string | null }) =>
    grokAccounts.selectAccount(args?.accountId ?? null)
  )
  ipcMain.handle(
    'grokAccounts:rename',
    (_event, args: { accountId: string; displayName: string | null }) =>
      grokAccounts.renameAccount(args.accountId, args.displayName ?? null)
  )
  ipcMain.handle('grokAccounts:remove', (_event, args: { accountId: string }) =>
    grokAccounts.removeAccount(args.accountId)
  )
  ipcMain.handle('grokAccounts:openDocs', () => {
    void shell.openExternal(GROK_CLI_DOCS_URL).catch(() => {})
    return true
  })
}

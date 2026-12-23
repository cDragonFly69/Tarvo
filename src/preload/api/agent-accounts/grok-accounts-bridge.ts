import { ipcRenderer } from 'electron'
import type { GrokAccountStatus } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  GROK_LOGIN_STATE_CHANGED_CHANNEL,
  type GrokAddAccountResult,
  type GrokLoginState,
  type GrokRateLimitAccountsState
} from '../../../shared/agent-accounts/grok/grok-managed-accounts'
import type { PreloadApi } from '../../api-types'

export const grokAccountsApi = {
  getStatus: (): Promise<GrokAccountStatus> => ipcRenderer.invoke('grokAccounts:getStatus'),
  list: (): Promise<GrokRateLimitAccountsState> => ipcRenderer.invoke('grokAccounts:list'),
  add: (): Promise<GrokAddAccountResult> => ipcRenderer.invoke('grokAccounts:add'),
  cancelLogin: (): Promise<boolean> => ipcRenderer.invoke('grokAccounts:cancelLogin'),
  getLoginState: (): Promise<GrokLoginState> => ipcRenderer.invoke('grokAccounts:getLoginState'),
  onLoginStateChanged: (callback: (state: GrokLoginState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: GrokLoginState): void =>
      callback(state)
    ipcRenderer.on(GROK_LOGIN_STATE_CHANGED_CHANNEL, listener)
    return () => ipcRenderer.removeListener(GROK_LOGIN_STATE_CHANGED_CHANNEL, listener)
  },
  select: (args: { accountId: string | null }): Promise<GrokRateLimitAccountsState> =>
    ipcRenderer.invoke('grokAccounts:select', args),
  rename: (args: {
    accountId: string
    displayName: string | null
  }): Promise<GrokRateLimitAccountsState> => ipcRenderer.invoke('grokAccounts:rename', args),
  remove: (args: { accountId: string }): Promise<GrokRateLimitAccountsState> =>
    ipcRenderer.invoke('grokAccounts:remove', args),
  openDocs: (): Promise<boolean> => ipcRenderer.invoke('grokAccounts:openDocs')
} satisfies PreloadApi['grokAccounts']

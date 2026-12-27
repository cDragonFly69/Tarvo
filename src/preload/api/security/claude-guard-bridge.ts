import { ipcRenderer } from 'electron'
import type {
  ClaudeGuardApi,
  ClaudeGuardWatchdogSnapshot
} from '../../../shared/security/claude-guard-types'

export const claudeGuardApi: ClaudeGuardApi = {
  inspectResidue: () => ipcRenderer.invoke('claudeGuard:inspectResidue'),
  cleanResidue: () => ipcRenderer.invoke('claudeGuard:cleanResidue'),
  getWatchdogSnapshot: () => ipcRenderer.invoke('claudeGuard:getWatchdogSnapshot'),
  setWatchdogWindowVisible: (visible) => ipcRenderer.send('claudeGuard:setWindowVisible', visible),
  onWatchdogUpdate: (cb) => {
    const listener = (_event: unknown, snapshot: ClaudeGuardWatchdogSnapshot): void => cb(snapshot)
    ipcRenderer.on('claudeGuard:watchdogUpdate', listener)
    return () => ipcRenderer.removeListener('claudeGuard:watchdogUpdate', listener)
  }
}

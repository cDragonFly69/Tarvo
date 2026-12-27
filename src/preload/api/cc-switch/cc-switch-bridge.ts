import { ipcRenderer } from 'electron'
import type { CcSwitchApi } from '../../../shared/cc-switch/cc-switch-types'

export const ccSwitchApi: CcSwitchApi = {
  switchDraft: (input) => ipcRenderer.invoke('ccSwitch:switchDraft', input),
  list: (app) => ipcRenderer.invoke('ccSwitch:list', app),
  models: (input) => ipcRenderer.invoke('ccSwitch:models', input),
  officialModels: (input) => ipcRenderer.invoke('ccSwitch:officialModels', input),
  accounts: (app) => ipcRenderer.invoke('ccSwitch:accounts', app),
  selection: (sessionId) => ipcRenderer.invoke('ccSwitch:selection', sessionId),
  select: (input) => ipcRenderer.invoke('ccSwitch:select', input)
}

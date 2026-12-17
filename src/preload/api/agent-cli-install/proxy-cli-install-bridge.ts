import { ipcRenderer } from 'electron'
import type {
  ProxyCliInstallAgent,
  ProxyCliInstallApi,
  ProxyCliInstallSnapshot
} from '../../../shared/network/proxy-cli-install'

export const proxyCliInstallApi = {
  getSnapshot: (): Promise<ProxyCliInstallSnapshot> =>
    ipcRenderer.invoke('proxy-cli-install:get-snapshot'),
  install: (agent: ProxyCliInstallAgent): Promise<ProxyCliInstallSnapshot> =>
    ipcRenderer.invoke('proxy-cli-install:install', agent),
  cancel: (agent: ProxyCliInstallAgent): Promise<ProxyCliInstallSnapshot> =>
    ipcRenderer.invoke('proxy-cli-install:cancel', agent),
  onSnapshotChanged: (callback: (snapshot: ProxyCliInstallSnapshot) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: ProxyCliInstallSnapshot): void =>
      callback(snapshot)
    ipcRenderer.on('proxy-cli-install:changed', listener)
    return () => ipcRenderer.removeListener('proxy-cli-install:changed', listener)
  }
} satisfies ProxyCliInstallApi

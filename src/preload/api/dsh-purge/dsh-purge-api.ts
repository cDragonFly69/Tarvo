import { ipcRenderer } from 'electron'
import type { DshPurgeProvisionOffer } from '../../../shared/dsh-purge/dsh-purge-provision-offer'

export type DshPurgeResult =
  | { ok: true; output: string }
  | { ok: false; code: 'disabled' | 'not_dsh_session' | 'cli_failed'; message: string }

/** 安装插槽的只读状态：有没有包、宿主解没解包、offer 从哪来。 */
export type DshPurgeProvisionState = {
  offer: DshPurgeProvisionOffer | null
  offerError: string | null
  installed: boolean
  hostUnpacked: boolean
  registered: boolean
}

export type DshPurgeStateResult = DshPurgeProvisionState | { code: 'disabled'; message: string }

export type DshPurgeApi = {
  status: () => Promise<DshPurgeResult>
  apply: () => Promise<DshPurgeResult>
  revert: () => Promise<DshPurgeResult>
  state: () => Promise<DshPurgeStateResult>
  install: () => Promise<DshPurgeResult>
}

export const dshPurgeApi = {
  status: () => ipcRenderer.invoke('dsh-purge:status'),
  apply: () => ipcRenderer.invoke('dsh-purge:apply'),
  revert: () => ipcRenderer.invoke('dsh-purge:revert'),
  state: () => ipcRenderer.invoke('dsh-purge:state'),
  install: () => ipcRenderer.invoke('dsh-purge:install')
} satisfies DshPurgeApi

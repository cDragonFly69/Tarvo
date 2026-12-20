import type { CheckClaude } from '../../../shared/muyu/environment-check/claude-readiness'
/** Muyu 环境检测的渲染层桥：与 Muyu preload 的 `environmentCheck` 对象逐个方法对齐。 */
import { ipcRenderer } from 'electron'
import type {
  MuyuEnvironmentBackupSummary,
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentFixResult,
  MuyuEnvironmentRestoreResult,
  MuyuIpStability,
  MuyuEnvironmentSettingsPane
} from '../../../shared/muyu/environment-check/environment-check-types'

export type MuyuEnvironmentStartupState = {
  confirmedAt: number | null
  skipNextLaunch: boolean
}

export type MuyuIpStabilityProgress = {
  running: boolean
  completed: number
  total: number
  samples: { ip: string; countryCode: string | null; family: 'ipv4' | 'ipv6'; host: string }[]
  cancelled: boolean
  verdict: string | null
}

export type MuyuEnvironmentCheckApi = {
  checkClaude: CheckClaude
  run: (item?: MuyuEnvironmentCheckItemId) => Promise<MuyuEnvironmentCheckReport>
  latest: () => Promise<MuyuEnvironmentCheckReport | null>
  fix: () => Promise<MuyuEnvironmentFixResult>
  backups: () => Promise<MuyuEnvironmentBackupSummary[]>
  restore: (item?: MuyuEnvironmentCheckItemId) => Promise<MuyuEnvironmentRestoreResult>
  confirm: () => Promise<boolean>
  isConfirmed: () => Promise<boolean>
  openSystemPane: (pane: MuyuEnvironmentSettingsPane) => Promise<boolean>
  startupState: () => Promise<MuyuEnvironmentStartupState>
  setSkipNextLaunch: (skip: boolean) => Promise<void>
  ipStability: (scope?: string) => Promise<MuyuIpStability>
  ipStabilityTest: (scope?: string) => Promise<MuyuIpStability | null>
  cancelIpStabilityTest: () => Promise<void>
  resetIpStability: (scope?: string) => Promise<void>
  onChanged: (handler: (report: MuyuEnvironmentCheckReport | null) => void) => () => void
  onIpStabilityProgress: (handler: (progress: MuyuIpStabilityProgress) => void) => () => void
}

export const muyuEnvironmentCheckApi: MuyuEnvironmentCheckApi = {
  checkClaude: (model) => ipcRenderer.invoke('muyu:environmentCheck:claude', model),
  run: (item) => ipcRenderer.invoke('muyu:environmentCheck:run', item),
  latest: () => ipcRenderer.invoke('muyu:environmentCheck:latest'),
  fix: () => ipcRenderer.invoke('muyu:environmentCheck:fix'),
  backups: () => ipcRenderer.invoke('muyu:environmentCheck:backups'),
  restore: (item) => ipcRenderer.invoke('muyu:environmentCheck:restore', item),
  confirm: () => ipcRenderer.invoke('muyu:environmentCheck:confirm'),
  isConfirmed: () => ipcRenderer.invoke('muyu:environmentCheck:confirmed'),
  openSystemPane: (pane) => ipcRenderer.invoke('muyu:environmentCheck:openSystemPane', pane),
  startupState: () => ipcRenderer.invoke('muyu:environmentCheck:startupState'),
  setSkipNextLaunch: (skip) => ipcRenderer.invoke('muyu:environmentCheck:skipNextLaunch', skip),
  ipStability: (scope) => ipcRenderer.invoke('muyu:environmentCheck:ipStability', scope),
  ipStabilityTest: (scope) => ipcRenderer.invoke('muyu:environmentCheck:ipStabilityTest', scope),
  cancelIpStabilityTest: () => ipcRenderer.invoke('muyu:environmentCheck:cancelIpStabilityTest'),
  resetIpStability: (scope) => ipcRenderer.invoke('muyu:environmentCheck:resetIpStability', scope),
  onChanged: (handler) => {
    const listener = (_event: unknown, report: MuyuEnvironmentCheckReport | null): void =>
      handler(report)
    ipcRenderer.on('muyu:environmentCheckChanged', listener)
    return () => ipcRenderer.removeListener('muyu:environmentCheckChanged', listener)
  },
  onIpStabilityProgress: (handler) => {
    const listener = (_event: unknown, progress: MuyuIpStabilityProgress): void => handler(progress)
    ipcRenderer.on('muyu:environmentIpStabilityChanged', listener)
    return () => ipcRenderer.removeListener('muyu:environmentIpStabilityChanged', listener)
  }
}

export type { MuyuEnvironmentCheckItemId }

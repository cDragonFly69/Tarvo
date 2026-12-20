import { createClaudeCheck } from './claude-readiness'
import {
  MUYU_ENVIRONMENT_CHECK_ITEM_IDS,
  type MuyuEnvironmentCheckItemId
} from '../../../shared/muyu/environment-check/environment-check-types'
/**
 * IPC 契约与 Muyu 1:1 对齐：
 *   muyu:environmentCheck:run / :latest / :fix / :confirm / :confirmed / :openSystemPane
 * 另加 Tavro 侧的 IP 稳定性主动测试与重置（Muyu 在设置页里单独暴露）。
 */
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type {
  MuyuEnvironmentBackupSummary,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentFixResult,
  MuyuEnvironmentRestoreResult,
  MuyuIpStability
} from '../../../shared/muyu/environment-check/environment-check-types'
import { isTrustedUIRenderer } from '../../ipc/ui'
import {
  cancelActiveIpStabilityTest,
  fixEnvironmentOnce,
  latestEnvironmentCheck,
  runActiveIpStabilityTest,
  runEnvironmentCheckOnce,
  startIpStabilityMonitor
} from './environment-check-service'
import {
  environmentBackupSummaries,
  restoreEnvironmentOnce
} from './environment-check-restore-action'
import {
  confirmEnvironmentCheck,
  isEnvironmentCheckConfirmed,
  readStartupConfirmState,
  setSkipNextLaunch
} from './environment-startup-state'
import { isKnownSettingsPane, openSystemSettingsPane } from './environment-check-fix'
import { readIpStability, readIpStabilityState, resetIpStability } from './ip-stability'

function assertTrustedWindow(event: IpcMainInvokeEvent): void {
  if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('环境检测只从主窗口调用。')
  }
}

export type MuyuEnvironmentCheckApi = {
  run: (item?: MuyuEnvironmentCheckItemId) => Promise<MuyuEnvironmentCheckReport>
  latest: () => Promise<MuyuEnvironmentCheckReport | null>
  fix: () => Promise<MuyuEnvironmentFixResult>
  backups: () => Promise<MuyuEnvironmentBackupSummary[]>
  restore: (item?: MuyuEnvironmentCheckItemId) => Promise<MuyuEnvironmentRestoreResult>
  confirm: () => Promise<boolean>
  isConfirmed: () => Promise<boolean>
  openSystemPane: (pane: string) => Promise<boolean>
  startupState: () => Promise<{ confirmedAt: number | null; skipNextLaunch: boolean }>
  setSkipNextLaunch: (skip: boolean) => Promise<void>
  ipStability: (scope?: string) => Promise<MuyuIpStability>
  ipStabilityTest: (scope?: string) => Promise<MuyuIpStability | null>
  cancelIpStabilityTest: () => Promise<void>
  resetIpStability: (scope?: string) => Promise<void>
}

export function registerMuyuEnvironmentCheckHandlers(
  resolve: Parameters<typeof createClaudeCheck>[0]
): void {
  const checkClaude = createClaudeCheck(resolve)
  ipcMain.handle('muyu:environmentCheck:claude', (event, model: unknown) => {
    assertTrustedWindow(event)
    return checkClaude(model)
  })
  ipcMain.handle('muyu:environmentCheck:run', async (event, id: unknown) => {
    assertTrustedWindow(event)
    const item = MUYU_ENVIRONMENT_CHECK_ITEM_IDS.find((key) => key === id)
    if (id !== undefined && !item) {
      throw new Error('Invalid environment check item')
    }
    return runEnvironmentCheckOnce(item)
  })
  ipcMain.handle('muyu:environmentCheck:latest', async (event) => {
    assertTrustedWindow(event)
    return latestEnvironmentCheck()
  })
  ipcMain.handle('muyu:environmentCheck:fix', async (event) => {
    assertTrustedWindow(event)
    return fixEnvironmentOnce()
  })
  ipcMain.handle('muyu:environmentCheck:backups', async (event) => {
    assertTrustedWindow(event)
    return environmentBackupSummaries()
  })
  ipcMain.handle('muyu:environmentCheck:restore', async (event, id: unknown) => {
    assertTrustedWindow(event)
    let item: MuyuEnvironmentCheckItemId | undefined
    if (id !== undefined) {
      item = MUYU_ENVIRONMENT_CHECK_ITEM_IDS.find((key) => key === id)
      if (!item) {
        throw new Error('Invalid environment check item')
      }
    }
    return restoreEnvironmentOnce(item)
  })
  ipcMain.handle('muyu:environmentCheck:confirm', async (event) => {
    assertTrustedWindow(event)
    return confirmEnvironmentCheck()
  })
  ipcMain.handle('muyu:environmentCheck:confirmed', async (event) => {
    assertTrustedWindow(event)
    return isEnvironmentCheckConfirmed()
  })
  ipcMain.handle('muyu:environmentCheck:openSystemPane', async (event, pane: unknown) => {
    assertTrustedWindow(event)
    if (!isKnownSettingsPane(pane)) {
      return false
    }
    return openSystemSettingsPane(pane)
  })
  ipcMain.handle('muyu:environmentCheck:startupState', async (event) => {
    assertTrustedWindow(event)
    return readStartupConfirmState()
  })
  ipcMain.handle('muyu:environmentCheck:skipNextLaunch', async (event, skip: unknown) => {
    assertTrustedWindow(event)
    await setSkipNextLaunch(skip === true)
  })
  ipcMain.handle('muyu:environmentCheck:ipStability', async (event, scope: unknown) => {
    assertTrustedWindow(event)
    return readIpStability(typeof scope === 'string' && scope ? scope : 'default')
  })
  ipcMain.handle('muyu:environmentCheck:ipStabilityState', async (event, scope: unknown) => {
    assertTrustedWindow(event)
    return readIpStabilityState(typeof scope === 'string' && scope ? scope : 'default')
  })
  ipcMain.handle('muyu:environmentCheck:ipStabilityTest', async (event, scope: unknown) => {
    assertTrustedWindow(event)
    return runActiveIpStabilityTest(typeof scope === 'string' && scope ? scope : 'default')
  })
  ipcMain.handle('muyu:environmentCheck:cancelIpStabilityTest', async (event) => {
    assertTrustedWindow(event)
    cancelActiveIpStabilityTest()
  })
  ipcMain.handle('muyu:environmentCheck:resetIpStability', async (event, scope: unknown) => {
    assertTrustedWindow(event)
    await resetIpStability(typeof scope === 'string' && scope ? scope : 'default')
  })
  startIpStabilityMonitor()
}

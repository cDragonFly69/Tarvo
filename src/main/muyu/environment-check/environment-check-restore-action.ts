/**
 * 恢复环境检测原始配置并重新检测：与一键修复共用服务层的检测结果广播。
 */
import type {
  MuyuEnvironmentBackupSummary,
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentRestoreResult
} from '../../../shared/muyu/environment-check/environment-check-types'
import { listBackupSummaries, restoreEnvironmentBackups } from './environment-check-backup'
import { runEnvironmentCheckOnce } from './environment-check-service'

let pendingRestore: Promise<MuyuEnvironmentRestoreResult> | null = null

export function restoreEnvironmentOnce(
  item?: MuyuEnvironmentCheckItemId
): Promise<MuyuEnvironmentRestoreResult> {
  pendingRestore ??= (async () => {
    const outcome = await restoreEnvironmentBackups(item)
    const report = await runEnvironmentCheckOnce(item)
    return {
      report,
      restoredItems: outcome.restoredItems,
      failures: outcome.failures,
      backups: outcome.backups,
      cancelledByUser: outcome.cancelledByUser,
      requiresLogoutOrRestart: outcome.requiresLogoutOrRestart
    }
  })().finally(() => {
    pendingRestore = null
  })
  return pendingRestore
}

export function environmentBackupSummaries(): Promise<MuyuEnvironmentBackupSummary[]> {
  return listBackupSummaries()
}

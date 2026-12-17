/**
 * 环境检测修复备份与恢复的对外入口。
 */
import type { MuyuEnvironmentCheckItemId } from '../../../shared/muyu/environment-check/environment-check-types'
import { captureTarget } from './environment-check-backup-capture'
import type {
  BackupTarget,
  EnvironmentBackupContext,
  EnvironmentBackupDeps,
  MuyuFixMutation,
  MuyuFixMutationOp
} from './environment-check-backup-model'
import {
  TARGET_SPECS,
  backupTargetKey,
  collectEarliestTargets,
  isItemId,
  resolveDeps,
  withStoreLock
} from './environment-check-backup-model'
import { readEntries, writeEntries } from './environment-check-backup-store'

export { listBackupSummaries, restoreEnvironmentBackups } from './environment-check-backup-restore'
export { backupStorePath } from './environment-check-backup-store'
export { validateBackupTarget } from './environment-check-backup-validation'
export type {
  EnvironmentBackupContext,
  EnvironmentBackupDeps,
  MuyuFixMutation,
  MuyuFixMutationOp,
  MuyuProcessRunner
} from './environment-check-backup-model'

export type MuyuFixBackupPreparation = {
  createdItemIds: MuyuEnvironmentCheckItemId[]
}

/** 保留最初快照：按底层目标唯一键去重，已有快照的检测项或目标跳过读取与覆盖。 */
export async function prepareFixBackups(
  mutations: MuyuFixMutation[],
  deps: EnvironmentBackupDeps = {},
  context: EnvironmentBackupContext = {}
): Promise<MuyuFixBackupPreparation> {
  if (mutations.length === 0) {
    return { createdItemIds: [] }
  }
  return withStoreLock(async () => {
    const resolved = resolveDeps(deps)
    const entries = await readEntries(resolved.backupRoot)
    const earliestTargets = collectEarliestTargets(entries)
    const grouped = new Map<MuyuEnvironmentCheckItemId, MuyuFixMutationOp[]>()
    for (const mutation of mutations) {
      if (!isItemId(mutation.itemId) || !(mutation.op in TARGET_SPECS)) {
        throw new Error('Invalid environment fix backup mutation')
      }
      const ops = grouped.get(mutation.itemId) ?? []
      if (!ops.includes(mutation.op)) {
        ops.push(mutation.op)
      }
      grouped.set(mutation.itemId, ops)
    }
    const createdItemIds: MuyuEnvironmentCheckItemId[] = []
    let changed = false
    for (const [itemId, ops] of grouped) {
      if (entries.some((entry) => entry.itemId === itemId)) {
        continue
      }
      const targets: BackupTarget[] = []
      for (const op of ops) {
        const spec = TARGET_SPECS[op]
        const targetKey = backupTargetKey(spec)
        if (earliestTargets.has(targetKey)) {
          continue
        }
        const target = await captureTarget(op, resolved.platform, resolved, context)
        earliestTargets.set(targetKey, target)
        targets.push(target)
      }
      if (targets.length === 0) {
        continue
      }
      entries.push({
        itemId,
        backedUpAt: resolved.now(),
        summary: targets.map((target) => target.summary).join(' · '),
        targets
      })
      createdItemIds.push(itemId)
      changed = true
    }
    if (changed) {
      await writeEntries(resolved.backupRoot, entries)
    }
    return { createdItemIds }
  })
}

/** 清理本次修复未生效时新增的残留备份，已有快照不受影响。 */
export async function removeBackupEntries(
  itemIds: MuyuEnvironmentCheckItemId[],
  deps: EnvironmentBackupDeps = {}
): Promise<void> {
  if (itemIds.length === 0) {
    return
  }
  return withStoreLock(async () => {
    const resolved = resolveDeps(deps)
    const entries = await readEntries(resolved.backupRoot)
    const remove = new Set(itemIds)
    const remaining = entries.filter((entry) => !remove.has(entry.itemId))
    if (remaining.length !== entries.length) {
      await writeEntries(resolved.backupRoot, remaining)
    }
  })
}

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

/** 保留最初快照：已有该检测项快照时完全跳过读取与覆盖。 */
export async function prepareFixBackups(
  mutations: MuyuFixMutation[],
  deps: EnvironmentBackupDeps = {},
  context: EnvironmentBackupContext = {}
): Promise<void> {
  if (mutations.length === 0) {
    return
  }
  return withStoreLock(async () => {
    const resolved = resolveDeps(deps)
    const entries = await readEntries(resolved.backupRoot)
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
    let changed = false
    for (const [itemId, ops] of grouped) {
      if (entries.some((entry) => entry.itemId === itemId)) {
        continue
      }
      const targets: BackupTarget[] = []
      const seen = new Set<string>()
      for (const op of ops) {
        const spec = TARGET_SPECS[op]
        const targetKey = `${spec.kind}:${spec.path}`
        if (seen.has(targetKey)) {
          continue
        }
        seen.add(targetKey)
        targets.push(await captureTarget(op, resolved.platform, resolved, context))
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
      changed = true
    }
    if (changed) {
      await writeEntries(resolved.backupRoot, entries)
    }
  })
}

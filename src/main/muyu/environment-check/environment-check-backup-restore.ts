/**
 * 按检测项恢复原始配置：校验快照目标后执行还原，失败保留快照可重试。
 */
import { errorMessage } from '../../../shared/errors/error-message'
import type {
  MuyuEnvironmentBackupSummary,
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentRestoreFailure
} from '../../../shared/muyu/environment-check/environment-check-types'
import type { MuyuProcessResult } from './run-process'
import type {
  BackupTarget,
  EnvironmentBackupDeps,
  ResolvedBackupDeps
} from './environment-check-backup-model'
import {
  ADMIN_TIMEOUT_MS,
  READ_TIMEOUT_MS,
  RestoreCancelledError,
  backupTargetKey,
  collectEarliestTargets,
  isItemId,
  parseRegistryTarget,
  resolveDeps,
  withStoreLock
} from './environment-check-backup-model'
import { readEntries, summarizeEntries, writeEntries } from './environment-check-backup-store'
import { validateBackupTarget } from './environment-check-backup-validation'

function ensureCommandOk(result: MuyuProcessResult, action: string): void {
  if (result.code !== 0) {
    const detail = `${result.stderr}\n${result.stdout}`.trim()
    throw new Error(`${action} failed${detail ? `: ${detail}` : ` (${result.code})`}`)
  }
}

function looksCancelled(output: MuyuProcessResult | null): boolean {
  if (!output) {
    return false
  }
  const text = `${output.stderr}\n${output.stdout}`.toLowerCase()
  return (
    text.includes('user canceled') ||
    text.includes('user cancelled') ||
    text.includes('(-128)') ||
    text.includes('dismissed')
  )
}

async function restoreTarget(
  target: BackupTarget,
  deps: ResolvedBackupDeps
): Promise<{ requiresLogoutOrRestart: boolean }> {
  const ok = (result: MuyuProcessResult, action: string): void => {
    ensureCommandOk(result, action)
  }
  switch (target.kind) {
    case 'macos-default': {
      const key = target.path.slice('NSGlobalDomain.'.length)
      if (!target.existed) {
        const result = await deps.run({
          program: '/usr/bin/defaults',
          args: ['delete', 'NSGlobalDomain', key],
          timeoutMs: READ_TIMEOUT_MS
        })
        if (
          result.code !== 0 &&
          !/does not exist|not found/i.test(`${result.stderr}\n${result.stdout}`)
        ) {
          ok(result, `Deleting ${key}`)
        }
        return { requiresLogoutOrRestart: key === 'AppleLanguages' }
      }
      if (key === 'AppleLanguages') {
        const values = target.value as string[]
        ok(
          await deps.run({
            program: '/usr/bin/defaults',
            args: ['write', 'NSGlobalDomain', key, '-array', ...values],
            timeoutMs: READ_TIMEOUT_MS
          }),
          `Restoring ${key}`
        )
        return { requiresLogoutOrRestart: true }
      }
      ok(
        await deps.run({
          program: '/usr/bin/defaults',
          args: ['write', 'NSGlobalDomain', key, '-string', target.value as string],
          timeoutMs: READ_TIMEOUT_MS
        }),
        `Restoring ${key}`
      )
      return { requiresLogoutOrRestart: false }
    }
    case 'macos-timezone': {
      const zone = target.value as string
      const script = `do shell script "/usr/sbin/systemsetup -settimezone ${zone} >/dev/null 2>&1 || /bin/ln -sf /usr/share/zoneinfo/${zone} /etc/localtime" with administrator privileges`
      const result = await deps.run({
        program: '/usr/bin/osascript',
        args: ['-e', script],
        timeoutMs: ADMIN_TIMEOUT_MS
      })
      if (result.code !== 0) {
        if (looksCancelled(result)) {
          throw new RestoreCancelledError('Administrator approval was cancelled')
        }
        ok(result, 'Restoring the time zone')
      }
      deps.env.TZ = zone
      return { requiresLogoutOrRestart: false }
    }
    case 'windows-registry': {
      const { key, valueName } = parseRegistryTarget(target.path)
      if (!target.existed) {
        const result = await deps.run({
          program: 'reg.exe',
          args: ['delete', key, '/v', valueName, '/f'],
          timeoutMs: READ_TIMEOUT_MS
        })
        if (
          result.code !== 0 &&
          !/unable to find|not find|cannot find|does not exist/i.test(
            `${result.stderr}\n${result.stdout}`
          )
        ) {
          ok(result, `Deleting registry value ${valueName}`)
        }
        return { requiresLogoutOrRestart: false }
      }
      ok(
        await deps.run({
          program: 'reg.exe',
          args: ['add', key, '/v', valueName, '/t', 'REG_SZ', '/d', target.value as string, '/f'],
          timeoutMs: READ_TIMEOUT_MS
        }),
        `Restoring registry value ${valueName}`
      )
      return { requiresLogoutOrRestart: false }
    }
    case 'windows-timezone': {
      ok(
        await deps.run({
          program: 'tzutil.exe',
          args: ['/s', target.value as string],
          timeoutMs: READ_TIMEOUT_MS
        }),
        'Restoring the time zone'
      )
      delete deps.env.TZ
      return { requiresLogoutOrRestart: false }
    }
    case 'linux-gsettings': {
      if (!target.existed) {
        ok(
          await deps.run({
            program: 'gsettings',
            args: ['reset', 'org.gnome.system.location', 'enabled'],
            timeoutMs: READ_TIMEOUT_MS
          }),
          'Resetting location services'
        )
        return { requiresLogoutOrRestart: false }
      }
      ok(
        await deps.run({
          program: 'gsettings',
          args: ['set', 'org.gnome.system.location', 'enabled', target.value as string],
          timeoutMs: READ_TIMEOUT_MS
        }),
        'Restoring location services'
      )
      return { requiresLogoutOrRestart: false }
    }
    case 'linux-locale': {
      const locale = target.existed ? (target.value as string) : ''
      ok(
        await deps.run({
          program: 'localectl',
          args: ['set-locale', `LANG=${locale}`],
          timeoutMs: ADMIN_TIMEOUT_MS
        }),
        'Restoring the system language'
      )
      if (target.existed) {
        deps.env.LANG = locale
      } else {
        delete deps.env.LANG
      }
      return { requiresLogoutOrRestart: true }
    }
    case 'linux-timezone': {
      const zone = target.value as string
      ok(
        await deps.run({
          program: 'timedatectl',
          args: ['set-timezone', zone],
          timeoutMs: ADMIN_TIMEOUT_MS
        }),
        'Restoring the time zone'
      )
      deps.env.TZ = zone
      return { requiresLogoutOrRestart: false }
    }
  }
}

export type MuyuEnvironmentRestoreOutcome = {
  restoredItems: MuyuEnvironmentCheckItemId[]
  failures: MuyuEnvironmentRestoreFailure[]
  backups: MuyuEnvironmentBackupSummary[]
  cancelledByUser: boolean
  requiresLogoutOrRestart: boolean
}

export async function listBackupSummaries(
  deps: EnvironmentBackupDeps = {}
): Promise<MuyuEnvironmentBackupSummary[]> {
  return withStoreLock(async () => {
    const resolved = resolveDeps(deps)
    return summarizeEntries(await readEntries(resolved.backupRoot))
  })
}

export async function restoreEnvironmentBackups(
  itemId: MuyuEnvironmentCheckItemId | undefined,
  deps: EnvironmentBackupDeps = {}
): Promise<MuyuEnvironmentRestoreOutcome> {
  if (itemId !== undefined && !isItemId(itemId)) {
    throw new Error('Invalid environment check item')
  }
  return withStoreLock(async () => {
    const resolved = resolveDeps(deps)
    const entries = await readEntries(resolved.backupRoot)
    const earliestTargets = collectEarliestTargets(entries)
    const selected = itemId ? entries.filter((entry) => entry.itemId === itemId) : entries
    if (itemId !== undefined && selected.length === 0) {
      throw new Error(`No saved backup exists for ${itemId}`)
    }
    let remaining = [...entries]
    const restoredItems: MuyuEnvironmentCheckItemId[] = []
    const failures: MuyuEnvironmentRestoreFailure[] = []
    const restoredTargetKeys = new Set<string>()
    let cancelledByUser = false
    let requiresLogoutOrRestart = false
    for (const entry of selected) {
      try {
        if (entry.targets.length === 0) {
          throw new Error('The saved backup has no restorable settings')
        }
        if (!isItemId(entry.itemId)) {
          throw new Error('Invalid backup item')
        }
        const canonicalTargets: BackupTarget[] = []
        const seen = new Set<string>()
        for (const target of entry.targets) {
          validateBackupTarget(target)
          const key = backupTargetKey(target)
          if (seen.has(key)) {
            continue
          }
          seen.add(key)
          if (itemId === undefined && restoredTargetKeys.has(key)) {
            continue
          }
          const canonical = earliestTargets.get(key) ?? target
          validateBackupTarget(canonical)
          canonicalTargets.push(canonical)
        }
        for (const target of canonicalTargets) {
          const outcome = await restoreTarget(target, resolved)
          requiresLogoutOrRestart ||= outcome.requiresLogoutOrRestart
          restoredTargetKeys.add(backupTargetKey(target))
        }
        remaining = remaining.filter((candidate) => candidate !== entry)
        await writeEntries(resolved.backupRoot, remaining)
        restoredItems.push(entry.itemId)
      } catch (error) {
        if (error instanceof RestoreCancelledError) {
          cancelledByUser = true
        }
        failures.push({ itemId: entry.itemId, message: errorMessage(error) })
      }
    }
    return {
      restoredItems,
      failures,
      backups: summarizeEntries(remaining),
      cancelledByUser,
      requiresLogoutOrRestart
    }
  })
}

/**
 * 恢复前的目标路径与取值校验：只允许白名单目标，拒绝路径穿越与命令注入。
 */
import type { BackupTarget } from './environment-check-backup-model'
import {
  ALLOWED_TARGETS,
  IANA_TIMEZONE_RE,
  LOCALE_RE,
  MAX_VALUE_LENGTH,
  WINDOWS_TIMEZONE_RE
} from './environment-check-backup-model'

export function validateBackupTarget(target: BackupTarget): void {
  if (!target || typeof target !== 'object') {
    throw new Error('Invalid backup target')
  }
  const { kind, path, existed, value, summary } = target
  if (
    typeof path !== 'string' ||
    !path ||
    path.includes('\0') ||
    /(^|[\\/])\.\.([\\/]|$)/.test(path)
  ) {
    throw new Error(`Unsafe backup target path: ${String(path)}`)
  }
  if (!ALLOWED_TARGETS.has(`${String(kind)}:${path}`)) {
    throw new Error(`Backup target is not allowed: ${String(kind)} ${path}`)
  }
  if (typeof existed !== 'boolean' || typeof summary !== 'string') {
    throw new Error('Invalid backup target metadata')
  }
  if (!existed) {
    if (value !== null) {
      throw new Error('Backup target marked absent must not carry a value')
    }
    if (kind === 'macos-timezone' || kind === 'windows-timezone' || kind === 'linux-timezone') {
      throw new Error('Time zone backup target must have existed')
    }
    return
  }
  const safeString = (candidate: unknown): candidate is string =>
    typeof candidate === 'string' &&
    candidate.length <= MAX_VALUE_LENGTH &&
    !candidate.includes('\0') &&
    !/[\r\n]/.test(candidate)
  switch (kind) {
    case 'macos-default':
      if (path.endsWith('.AppleLanguages')) {
        if (
          !Array.isArray(value) ||
          value.some((entry) => !safeString(entry) || entry.length > 256)
        ) {
          throw new Error('Invalid preferred languages backup value')
        }
      } else if (!safeString(value)) {
        throw new Error('Invalid macOS default backup value')
      }
      return
    case 'macos-timezone':
    case 'linux-timezone':
      if (typeof value !== 'string' || !IANA_TIMEZONE_RE.test(value)) {
        throw new Error('Invalid time zone backup value')
      }
      return
    case 'windows-timezone':
      if (typeof value !== 'string' || !WINDOWS_TIMEZONE_RE.test(value)) {
        throw new Error('Invalid Windows time zone backup value')
      }
      return
    case 'windows-registry':
      if (!safeString(value)) {
        throw new Error('Invalid registry backup value')
      }
      return
    case 'linux-gsettings':
      if (value !== 'true' && value !== 'false') {
        throw new Error('Invalid location services backup value')
      }
      return
    case 'linux-locale':
      if (typeof value !== 'string' || !LOCALE_RE.test(value)) {
        throw new Error('Invalid locale backup value')
      }
  }
}

/**
 * 环境检测修复备份的数据模型、目标白名单与依赖解析。
 */
import { join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  MUYU_ENVIRONMENT_CHECK_ITEM_IDS,
  type MuyuEnvironmentCheckItemId
} from '../../../shared/muyu/environment-check/environment-check-types'
import { runProcess, type MuyuProcessResult } from './run-process'

export const BUNDLE_DIR_NAME = 'muyu-environment-check-backups'
export const READ_TIMEOUT_MS = 8_000
export const ADMIN_TIMEOUT_MS = 60_000
export const IANA_TIMEZONE_RE = /^(?:UTC|[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/
export const WINDOWS_TIMEZONE_RE = /^[A-Za-z0-9_+\-\s]{1,128}$/
export const LOCALE_RE = /^[A-Za-z0-9_.@+-]{1,128}$/
export const MAX_VALUE_LENGTH = 4096

export type MuyuProcessRunner = (input: {
  program: string
  args: string[]
  timeoutMs?: number
}) => Promise<MuyuProcessResult>

export type EnvironmentBackupDeps = {
  platform?: NodeJS.Platform
  run?: MuyuProcessRunner
  backupRoot?: string
  now?: () => number
  env?: Record<string, string | undefined>
}

export type EnvironmentBackupContext = {
  fallbackTimezone?: string | null
  fallbackLocale?: string | null
}

export type MuyuFixMutationOp =
  | 'macos-default-apple-locale'
  | 'macos-default-apple-country'
  | 'macos-default-apple-languages'
  | 'macos-timezone'
  | 'windows-registry-location'
  | 'windows-registry-geo-name'
  | 'windows-registry-geo-nation'
  | 'windows-timezone'
  | 'linux-gsettings-location'
  | 'linux-locale'
  | 'linux-timezone'

export type MuyuFixMutation = {
  itemId: MuyuEnvironmentCheckItemId
  op: MuyuFixMutationOp
}

export type TargetKind =
  | 'macos-default'
  | 'macos-timezone'
  | 'windows-registry'
  | 'windows-timezone'
  | 'linux-gsettings'
  | 'linux-locale'
  | 'linux-timezone'

export type BackupTarget = {
  kind: TargetKind
  path: string
  existed: boolean
  value: string | string[] | null
  summary: string
}

export type BackupEntry = {
  itemId: MuyuEnvironmentCheckItemId
  backedUpAt: number
  summary: string
  targets: BackupTarget[]
}

export type PersistedBackups = {
  version: 1
  entries: BackupEntry[]
}

export type TargetSpec = {
  kind: TargetKind
  path: string
  label: string
}

export const WIN_LOCATION_KEY =
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location'
const WIN_GEO_KEY = 'HKCU\\Control Panel\\International\\Geo'

export const TARGET_SPECS: Record<MuyuFixMutationOp, TargetSpec> = {
  'macos-default-apple-locale': {
    kind: 'macos-default',
    path: 'NSGlobalDomain.AppleLocale',
    label: 'Region locale'
  },
  'macos-default-apple-country': {
    kind: 'macos-default',
    path: 'NSGlobalDomain.Country',
    label: 'Region country'
  },
  'macos-default-apple-languages': {
    kind: 'macos-default',
    path: 'NSGlobalDomain.AppleLanguages',
    label: 'Preferred languages'
  },
  'macos-timezone': { kind: 'macos-timezone', path: '/etc/localtime', label: 'Time zone' },
  'windows-registry-location': {
    kind: 'windows-registry',
    path: `${WIN_LOCATION_KEY}\\Value`,
    label: 'Location services'
  },
  'windows-registry-geo-name': {
    kind: 'windows-registry',
    path: `${WIN_GEO_KEY}\\Name`,
    label: 'Region name'
  },
  'windows-registry-geo-nation': {
    kind: 'windows-registry',
    path: `${WIN_GEO_KEY}\\Nation`,
    label: 'Region code'
  },
  'windows-timezone': { kind: 'windows-timezone', path: 'system.timezone', label: 'Time zone' },
  'linux-gsettings-location': {
    kind: 'linux-gsettings',
    path: 'org.gnome.system.location:enabled',
    label: 'Location services'
  },
  'linux-locale': { kind: 'linux-locale', path: 'system.locale', label: 'System language' },
  'linux-timezone': { kind: 'linux-timezone', path: '/etc/localtime', label: 'Time zone' }
}

export const ALLOWED_TARGETS = new Set(
  Object.values(TARGET_SPECS).map((spec) => `${spec.kind}:${spec.path}`)
)

export class RestoreCancelledError extends Error {}

let storeQueue: Promise<unknown> = Promise.resolve()

export function withStoreLock<T>(task: () => Promise<T>): Promise<T> {
  const run = storeQueue.then(task, task)
  storeQueue = run.catch(() => undefined)
  return run
}

export type ResolvedBackupDeps = {
  platform: NodeJS.Platform
  run: MuyuProcessRunner
  backupRoot: string
  now: () => number
  env: Record<string, string | undefined>
}

export function resolveDeps(deps: EnvironmentBackupDeps): ResolvedBackupDeps {
  return {
    platform: deps.platform ?? process.platform,
    run: deps.run ?? runProcess,
    backupRoot: deps.backupRoot ?? join(getAppEnvironment().getPath('userData'), BUNDLE_DIR_NAME),
    now: deps.now ?? Date.now,
    env: deps.env ?? process.env
  }
}

export function backupTargetKey(target: { kind: string; path: string }): string {
  return `${target.kind}:${target.path}`
}

/** 同一底层目标只保留最早捕获的原始快照，修复后的值不能覆盖它。 */
export function collectEarliestTargets(entries: BackupEntry[]): Map<string, BackupTarget> {
  const earliest = new Map<string, { backedUpAt: number; target: BackupTarget }>()
  for (const entry of entries) {
    for (const target of entry.targets) {
      const key = backupTargetKey(target)
      const current = earliest.get(key)
      if (!current || entry.backedUpAt < current.backedUpAt) {
        earliest.set(key, { backedUpAt: entry.backedUpAt, target })
      }
    }
  }
  return new Map([...earliest].map(([key, value]) => [key, value.target]))
}

export function parseRegistryTarget(path: string): { key: string; valueName: string } {
  const index = path.lastIndexOf('\\')
  return { key: path.slice(0, index), valueName: path.slice(index + 1) }
}

export function isItemId(value: unknown): value is MuyuEnvironmentCheckItemId {
  return (
    typeof value === 'string' &&
    (MUYU_ENVIRONMENT_CHECK_ITEM_IDS as readonly string[]).includes(value)
  )
}

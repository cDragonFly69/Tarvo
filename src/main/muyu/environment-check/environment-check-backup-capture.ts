/**
 * 修复前采集系统原始配置并写入备份（已有快照的检测项跳过，保留最初原始值）。
 */
import { ianaTimezoneToWindows } from './timezone-tables'
import type {
  BackupTarget,
  EnvironmentBackupContext,
  MuyuFixMutationOp,
  ResolvedBackupDeps,
  TargetSpec
} from './environment-check-backup-model'
import {
  IANA_TIMEZONE_RE,
  LOCALE_RE,
  READ_TIMEOUT_MS,
  TARGET_SPECS,
  WINDOWS_TIMEZONE_RE,
  parseRegistryTarget
} from './environment-check-backup-model'
import { describeTarget } from './environment-check-backup-store'
import {
  GSETTINGS_MISSING_RE,
  LOCALE_MISSING_RE,
  REGISTRY_MISSING_RE,
  parseDefaultArray,
  parseZoneinfoPath
} from './environment-check-capture-parsing'

function absentTarget(spec: TargetSpec): BackupTarget {
  return {
    kind: spec.kind,
    path: spec.path,
    existed: false,
    value: null,
    summary: describeTarget(spec, false, null)
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function captureDefault(deps: ResolvedBackupDeps, spec: TargetSpec): Promise<BackupTarget> {
  const key = spec.path.slice('NSGlobalDomain.'.length)
  const isArray = key === 'AppleLanguages'
  const result = await deps.run({
    program: '/usr/bin/defaults',
    args: ['read', 'NSGlobalDomain', key],
    timeoutMs: READ_TIMEOUT_MS
  })
  if (result.code === 0) {
    const rawValue = result.stdout.trim()
    const value: string | string[] = isArray
      ? parseDefaultArray(result.stdout)
      : rawValue.startsWith('"') && rawValue.endsWith('"')
        ? rawValue.slice(1, -1).replace(/\\(.)/g, '$1')
        : rawValue
    return {
      kind: spec.kind,
      path: spec.path,
      existed: true,
      value,
      summary: describeTarget(spec, true, value)
    }
  }
  const output = `${result.stderr}\n${result.stdout}`
  if (/does not exist|not found/i.test(output)) {
    return {
      kind: spec.kind,
      path: spec.path,
      existed: false,
      value: null,
      summary: describeTarget(spec, false, null)
    }
  }
  throw new Error(`Could not read ${spec.label}: ${output.trim() || result.code}`)
}

async function captureTimezone(
  platform: NodeJS.Platform,
  deps: ResolvedBackupDeps,
  context: EnvironmentBackupContext
): Promise<BackupTarget> {
  const spec =
    TARGET_SPECS[
      platform === 'win32'
        ? 'windows-timezone'
        : platform === 'darwin'
          ? 'macos-timezone'
          : 'linux-timezone'
    ]
  let value: string | null = null
  if (platform === 'win32') {
    const result = await deps.run({
      program: 'tzutil.exe',
      args: ['/g'],
      timeoutMs: READ_TIMEOUT_MS
    })
    const zone = result.code === 0 ? result.stdout.trim() : ''
    if (WINDOWS_TIMEZONE_RE.test(zone)) {
      value = zone
    } else if (context.fallbackTimezone && IANA_TIMEZONE_RE.test(context.fallbackTimezone)) {
      value = ianaTimezoneToWindows(context.fallbackTimezone) ?? null
    }
  } else {
    const result = await deps.run({
      program: 'readlink',
      args: ['/etc/localtime'],
      timeoutMs: READ_TIMEOUT_MS
    })
    value = result.code === 0 ? parseZoneinfoPath(result.stdout) : null
    if (!value && platform === 'darwin') {
      const systemsetup = await deps.run({
        program: '/usr/sbin/systemsetup',
        args: ['-gettimezone'],
        timeoutMs: READ_TIMEOUT_MS
      })
      const match = /Time Zone:\s*(\S+)/.exec(systemsetup.stdout)
      if (systemsetup.code === 0 && match?.[1] && IANA_TIMEZONE_RE.test(match[1])) {
        value = match[1]
      }
    }
    if (!value && platform === 'linux') {
      const timedatectl = await deps.run({
        program: 'timedatectl',
        args: ['show', '-p', 'Timezone', '--value'],
        timeoutMs: READ_TIMEOUT_MS
      })
      const zone = timedatectl.code === 0 ? timedatectl.stdout.trim() : ''
      if (IANA_TIMEZONE_RE.test(zone)) {
        value = zone
      }
    }
    if (!value && context.fallbackTimezone && IANA_TIMEZONE_RE.test(context.fallbackTimezone)) {
      value = context.fallbackTimezone
    }
  }
  if (!value) {
    throw new Error('Could not read the current system time zone for backup')
  }
  return {
    kind: spec.kind,
    path: spec.path,
    existed: true,
    value,
    summary: describeTarget(spec, true, value)
  }
}

async function captureRegistry(deps: ResolvedBackupDeps, spec: TargetSpec): Promise<BackupTarget> {
  const { key, valueName } = parseRegistryTarget(spec.path)
  const result = await deps.run({
    program: 'reg.exe',
    args: ['query', key, '/v', valueName],
    timeoutMs: READ_TIMEOUT_MS
  })
  if (result.code === 0) {
    const pattern = new RegExp(`^\\s*${escapeRegExp(valueName)}\\s+REG_\\w+\\s?(.*)$`, 'i')
    for (const line of result.stdout.split(/\r?\n/)) {
      const match = pattern.exec(line)
      if (match) {
        const value = match[1].trim()
        return {
          kind: spec.kind,
          path: spec.path,
          existed: true,
          value,
          summary: describeTarget(spec, true, value)
        }
      }
    }
    throw new Error(`Could not parse ${spec.label} from the registry`)
  }
  const output = `${result.stderr}\n${result.stdout}`.trim()
  if (REGISTRY_MISSING_RE.test(output)) {
    return absentTarget(spec)
  }
  throw new Error(`Could not read ${spec.label} from the registry: ${output || result.code}`)
}

async function captureGsettings(deps: ResolvedBackupDeps, spec: TargetSpec): Promise<BackupTarget> {
  const result = await deps.run({
    program: 'gsettings',
    args: ['get', 'org.gnome.system.location', 'enabled'],
    timeoutMs: READ_TIMEOUT_MS
  })
  if (result.code === 0) {
    const value = result.stdout.trim().toLowerCase()
    if (value !== 'true' && value !== 'false') {
      throw new Error(`Unexpected ${spec.label} value: ${value}`)
    }
    return {
      kind: spec.kind,
      path: spec.path,
      existed: true,
      value,
      summary: describeTarget(spec, true, value)
    }
  }
  const output = `${result.stderr}\n${result.stdout}`.trim()
  if (GSETTINGS_MISSING_RE.test(output)) {
    return absentTarget(spec)
  }
  throw new Error(`Could not read ${spec.label}: ${output || result.code}`)
}

async function captureLocale(
  deps: ResolvedBackupDeps,
  spec: TargetSpec,
  context: EnvironmentBackupContext
): Promise<BackupTarget> {
  const result = await deps.run({
    program: 'localectl',
    args: ['status'],
    timeoutMs: READ_TIMEOUT_MS
  })
  if (result.code !== 0) {
    const output = `${result.stderr}\n${result.stdout}`.trim()
    if (LOCALE_MISSING_RE.test(output)) {
      return absentTarget(spec)
    }
    throw new Error(`Could not read ${spec.label}: ${output || result.code}`)
  }
  const match = /LANG=([^\s"']+)/.exec(result.stdout)
  let value = match?.[1] ?? null
  if (!value && context.fallbackLocale && LOCALE_RE.test(context.fallbackLocale)) {
    value = context.fallbackLocale
  }
  if (value) {
    return {
      kind: spec.kind,
      path: spec.path,
      existed: true,
      value,
      summary: describeTarget(spec, true, value)
    }
  }
  return absentTarget(spec)
}

export async function captureTarget(
  op: MuyuFixMutationOp,
  platform: NodeJS.Platform,
  deps: ResolvedBackupDeps,
  context: EnvironmentBackupContext
): Promise<BackupTarget> {
  const spec = TARGET_SPECS[op]
  switch (op) {
    case 'macos-default-apple-locale':
    case 'macos-default-apple-country':
    case 'macos-default-apple-languages':
      return captureDefault(deps, spec)
    case 'macos-timezone':
    case 'windows-timezone':
    case 'linux-timezone':
      return captureTimezone(platform, deps, context)
    case 'windows-registry-location':
    case 'windows-registry-geo-name':
    case 'windows-registry-geo-nation':
      return captureRegistry(deps, spec)
    case 'linux-gsettings-location':
      return captureGsettings(deps, spec)
    case 'linux-locale':
      return captureLocale(deps, spec, context)
  }
}

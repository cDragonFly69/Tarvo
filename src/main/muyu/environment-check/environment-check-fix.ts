/**
 * 复刻 Muyu main bundle 的 Fmn（一键修复）与 Pmn（打开系统设置面板）：
 * macOS 用 defaults/osascript（时区需要管理员授权），Windows 用 reg.exe/tzutil.exe，
 * Linux 用 gsettings/timedatectl/localectl。
 */
import { shell } from 'electron'
import {
  isMainlandChinaCountry,
  isMainlandChinaTimezone
} from '../../../shared/muyu/environment-check/mainland-china-signals'
import {
  targetLocaleForCountry,
  type MuyuTargetLocale
} from '../../../shared/muyu/environment-check/target-locale'
import type {
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentSettingsPane
} from '../../../shared/muyu/environment-check/environment-check-types'
import {
  prepareFixBackups,
  removeBackupEntries,
  type EnvironmentBackupDeps
} from './environment-check-backup'
import { planEnvironmentFixMutations } from './environment-check-fix-mutations'
import {
  applyDarwinFixes,
  applyLinuxFixes,
  applyWindowsFixes
} from './environment-check-fix-platforms'
import { runProcess } from './run-process'

const FIX_TIMEOUT_MS = 8_000
const IANA_TIMEZONE_RE = /^(?:UTC|[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/

const MAC_PANES: Record<MuyuEnvironmentSettingsPane, string> = {
  'location-services':
    'x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices',
  timezone: 'x-apple.systempreferences:com.apple.preference.datetime',
  region: 'x-apple.systempreferences:com.apple.Localization-Settings.extension',
  language: 'x-apple.systempreferences:com.apple.Localization-Settings.extension',
  network: 'x-apple.systempreferences:com.apple.Network-Settings.extension'
}

const WINDOWS_PANES: Record<MuyuEnvironmentSettingsPane, string> = {
  'location-services': 'ms-settings:privacy-location',
  timezone: 'ms-settings:dateandtime',
  region: 'ms-settings:regionformatting',
  language: 'ms-settings:regionlanguage',
  network: 'ms-settings:network-proxy'
}

const LINUX_PANES: Record<MuyuEnvironmentSettingsPane, string> = {
  'location-services': 'privacy',
  timezone: 'datetime',
  region: 'region',
  language: 'region',
  network: 'network'
}

export function isKnownSettingsPane(value: unknown): value is MuyuEnvironmentSettingsPane {
  return (
    value === 'location-services' ||
    value === 'timezone' ||
    value === 'region' ||
    value === 'language' ||
    value === 'network'
  )
}

export async function openSystemSettingsPane(pane: MuyuEnvironmentSettingsPane): Promise<boolean> {
  if (process.platform === 'darwin') {
    await shell.openExternal(MAC_PANES[pane]).catch(() => undefined)
    return true
  }
  if (process.platform === 'win32') {
    await shell.openExternal(WINDOWS_PANES[pane]).catch(() => undefined)
    return true
  }
  await runProcess({
    program: 'gnome-control-center',
    args: [LINUX_PANES[pane]],
    timeoutMs: FIX_TIMEOUT_MS
  }).catch(() => null)
  return true
}

export type MuyuFixOutcome = {
  cancelledByUser: boolean
  requiresLogoutOrRestart: boolean
  appliedItems: MuyuEnvironmentCheckItemId[]
}

export type EnvironmentFixDeps = EnvironmentBackupDeps

export async function applyEnvironmentFixes(
  report: MuyuEnvironmentCheckReport,
  deps: EnvironmentFixDeps = {}
): Promise<MuyuFixOutcome> {
  const platform = deps.platform ?? process.platform
  const run = deps.run ?? runProcess
  const env = deps.env ?? process.env
  const byId = new Map(report.items.map((item) => [item.id, item]))
  const timezoneItem = byId.get('timezone')
  const locationMatchItem = byId.get('location-match')
  const languageItem = byId.get('system-language')
  const locationServicesItem = byId.get('location-services')
  const proxyTimezone = report.proxyIp?.timezone?.trim() ?? null
  const proxyIsMainland = isMainlandChinaCountry(
    report.proxyIp?.countryCode,
    report.proxyIp?.countryName
  )
  const targetTimezone =
    proxyTimezone &&
    IANA_TIMEZONE_RE.test(proxyTimezone) &&
    !proxyIsMainland &&
    !isMainlandChinaTimezone(proxyTimezone)
      ? proxyTimezone
      : null
  const fixTimezone = Boolean(
    timezoneItem &&
    timezoneItem.status !== 'pass' &&
    timezoneItem.fixKind === 'auto' &&
    targetTimezone
  )
  const fixRegion = Boolean(
    locationMatchItem &&
    locationMatchItem.status !== 'pass' &&
    locationMatchItem.fixKind === 'auto' &&
    locationMatchItem.settingsPane === 'region'
  )
  const fixLanguage = Boolean(
    languageItem && languageItem.status !== 'pass' && languageItem.fixKind === 'auto'
  )
  const locationServiceItems: MuyuEnvironmentCheckItemId[] = []
  if (
    locationServicesItem &&
    locationServicesItem.status !== 'pass' &&
    locationServicesItem.fixKind === 'auto'
  ) {
    locationServiceItems.push('location-services')
  }
  if (
    locationMatchItem &&
    locationMatchItem.status !== 'pass' &&
    locationMatchItem.fixKind === 'auto' &&
    locationMatchItem.settingsPane === 'location-services'
  ) {
    locationServiceItems.push('location-match')
  }
  const fixLocationServices = locationServiceItems.length > 0
  const targetLocale: MuyuTargetLocale | null = proxyIsMainland
    ? null
    : targetLocaleForCountry(
        report.proxyIp?.countryCode,
        report.proxyIp?.languages,
        report.local.systemLanguage ?? report.local.systemLocale
      )
  const mutations = planEnvironmentFixMutations({
    platform,
    fixTimezone,
    fixRegion,
    fixLanguage,
    fixLocationServices,
    locationServiceItems,
    hasTargetTimezone: targetTimezone !== null,
    hasTargetLocale: targetLocale !== null
  })
  const prepared = await prepareFixBackups(mutations, deps, {
    fallbackTimezone: report.local.timezone,
    fallbackLocale: report.local.systemLocale ?? report.local.systemLanguage
  })
  const outcome =
    platform === 'darwin'
      ? await applyDarwinFixes({
          fixRegion,
          fixLanguage,
          fixTimezone,
          targetLocale,
          targetTimezone,
          run,
          env
        })
      : platform === 'win32'
        ? await applyWindowsFixes({
            fixRegion,
            fixLocationServices,
            fixTimezone,
            locationServiceItems,
            targetLocale,
            targetTimezone,
            run,
            env
          })
        : await applyLinuxFixes({
            fixRegion,
            fixLanguage,
            fixLocationServices,
            fixTimezone,
            locationServiceItems,
            targetLocale,
            targetTimezone,
            run,
            env
          })
  const applied = new Set(outcome.appliedItemIds)
  const staleItemIds = prepared.createdItemIds.filter((itemId) => !applied.has(itemId))
  if (staleItemIds.length > 0) {
    await removeBackupEntries(staleItemIds, deps)
  }
  return {
    cancelledByUser: outcome.cancelledByUser,
    requiresLogoutOrRestart: outcome.requiresLogoutOrRestart,
    appliedItems: outcome.appliedItemIds
  }
}

export function fixableItemIds(report: MuyuEnvironmentCheckReport): MuyuEnvironmentCheckItemId[] {
  return report.items.filter((item) => item.status !== 'pass').map((item) => item.id)
}

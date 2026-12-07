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
import { runProcess, type MuyuProcessResult } from './run-process'
import { REGION_TO_NATION_CODE, ianaTimezoneToWindows } from './timezone-tables'

const FIX_TIMEOUT_MS = 8_000
const ADMIN_FIX_TIMEOUT_MS = 60_000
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

export type MuyuFixOutcome = {
  cancelledByUser: boolean
  requiresLogoutOrRestart: boolean
}

export async function applyEnvironmentFixes(
  report: MuyuEnvironmentCheckReport
): Promise<MuyuFixOutcome> {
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
  const fixLocationServices = Boolean(
    (locationServicesItem &&
      locationServicesItem.status !== 'pass' &&
      locationServicesItem.fixKind === 'auto') ||
    (locationMatchItem &&
      locationMatchItem.status !== 'pass' &&
      locationMatchItem.fixKind === 'auto' &&
      locationMatchItem.settingsPane === 'location-services')
  )
  const targetLocale: MuyuTargetLocale | null = proxyIsMainland
    ? null
    : targetLocaleForCountry(
        report.proxyIp?.countryCode,
        report.proxyIp?.languages,
        report.local.systemLanguage ?? report.local.systemLocale
      )
  let cancelledByUser = false
  let requiresLogoutOrRestart = false

  if (process.platform === 'darwin') {
    if ((fixRegion || fixLanguage) && targetLocale) {
      await runProcess({
        program: '/usr/bin/defaults',
        args: ['write', 'NSGlobalDomain', 'AppleLocale', targetLocale.appleLocale],
        timeoutMs: FIX_TIMEOUT_MS
      }).catch(() => null)
      await runProcess({
        program: '/usr/bin/defaults',
        args: ['write', 'NSGlobalDomain', 'Country', targetLocale.country],
        timeoutMs: FIX_TIMEOUT_MS
      }).catch(() => null)
    }
    if (fixLanguage && targetLocale) {
      const result = await runProcess({
        program: '/usr/bin/defaults',
        args: [
          'write',
          'NSGlobalDomain',
          'AppleLanguages',
          '-array',
          targetLocale.appleLanguageTag
        ],
        timeoutMs: FIX_TIMEOUT_MS
      }).catch(() => null)
      if (result?.code === 0) {
        requiresLogoutOrRestart = true
      }
    }
    if (fixTimezone && targetTimezone) {
      const script = `do shell script "/usr/sbin/systemsetup -settimezone ${targetTimezone} >/dev/null 2>&1 || /bin/ln -sf /usr/share/zoneinfo/${targetTimezone} /etc/localtime" with administrator privileges`
      const result = await runProcess({
        program: '/usr/bin/osascript',
        args: ['-e', script],
        timeoutMs: ADMIN_FIX_TIMEOUT_MS
      }).catch(() => null)
      if (result && result.code === 0) {
        process.env.TZ = targetTimezone
      } else if (looksCancelled(result)) {
        cancelledByUser = true
      }
    }
    return { cancelledByUser, requiresLogoutOrRestart }
  }

  if (process.platform === 'win32') {
    if (fixLocationServices) {
      await runProcess({
        program: 'reg.exe',
        args: [
          'add',
          'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
          '/v',
          'Value',
          '/t',
          'REG_SZ',
          '/d',
          'Deny',
          '/f'
        ],
        timeoutMs: FIX_TIMEOUT_MS
      }).catch(() => null)
    }
    if (fixRegion && targetLocale) {
      await runProcess({
        program: 'reg.exe',
        args: [
          'add',
          'HKCU\\Control Panel\\International\\Geo',
          '/v',
          'Name',
          '/t',
          'REG_SZ',
          '/d',
          targetLocale.country,
          '/f'
        ],
        timeoutMs: FIX_TIMEOUT_MS
      }).catch(() => null)
      const nation = REGION_TO_NATION_CODE[targetLocale.country] ?? '244'
      await runProcess({
        program: 'reg.exe',
        args: [
          'add',
          'HKCU\\Control Panel\\International\\Geo',
          '/v',
          'Nation',
          '/t',
          'REG_SZ',
          '/d',
          nation,
          '/f'
        ],
        timeoutMs: FIX_TIMEOUT_MS
      }).catch(() => null)
    }
    if (fixTimezone && targetTimezone) {
      const windowsZone = ianaTimezoneToWindows(targetTimezone)
      if (windowsZone) {
        const result = await runProcess({
          program: 'tzutil.exe',
          args: ['/s', windowsZone],
          timeoutMs: FIX_TIMEOUT_MS
        }).catch(() => null)
        if (result?.code === 0) {
          process.env.TZ = targetTimezone
        }
      }
    }
    return { cancelledByUser, requiresLogoutOrRestart }
  }

  if (fixLocationServices) {
    await runProcess({
      program: 'gsettings',
      args: ['set', 'org.gnome.system.location', 'enabled', 'false'],
      timeoutMs: FIX_TIMEOUT_MS
    }).catch(() => null)
  }
  if (fixTimezone && targetTimezone) {
    const result = await runProcess({
      program: 'timedatectl',
      args: ['set-timezone', targetTimezone],
      timeoutMs: ADMIN_FIX_TIMEOUT_MS
    }).catch(() => null)
    if (result?.code === 0) {
      process.env.TZ = targetTimezone
    } else if (looksCancelled(result)) {
      cancelledByUser = true
    }
  }
  if ((fixRegion || fixLanguage) && targetLocale) {
    const result = await runProcess({
      program: 'localectl',
      args: ['set-locale', `LANG=${targetLocale.posixLocale}`],
      timeoutMs: ADMIN_FIX_TIMEOUT_MS
    }).catch(() => null)
    if (result?.code === 0) {
      process.env.LANG = targetLocale.posixLocale
      requiresLogoutOrRestart = true
    } else if (looksCancelled(result)) {
      cancelledByUser = true
    }
  }
  return { cancelledByUser, requiresLogoutOrRestart }
}

export function fixableItemIds(report: MuyuEnvironmentCheckReport): MuyuEnvironmentCheckItemId[] {
  return report.items.filter((item) => item.status !== 'pass').map((item) => item.id)
}

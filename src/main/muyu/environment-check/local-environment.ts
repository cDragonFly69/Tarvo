import { shellProxyConflicts } from './shell-proxy-conflicts'
import type { MuyuEnvironmentRoute } from '../../../shared/muyu/environment-check/environment-check-types'
/**
 * 复刻 Muyu main bundle 的本地环境采集（shn / chn / dhn / fhn / mhn / hhn / ahn）：
 * 时区、地区、系统语言、定位服务状态、定位坐标，以及"外部官方 Claude 桌面端是否在跑"。
 */
import { app } from 'electron'
import { readFile, readlink } from 'node:fs/promises'
import { isIP } from 'node:net'
import type {
  MuyuCoordinates,
  MuyuLocalEnvironment,
  MuyuLocationServicesState
} from '../../../shared/muyu/environment-check/environment-check-types'
import {
  normalizeCountryCode,
  parseLocaleTag
} from '../../../shared/muyu/environment-check/mainland-china-signals'
import { detectExternalClaudeDesktop } from './external-claude-desktop'
import { runProcess } from './run-process'
import { countryNameToIso2, windowsTimezoneToIana } from './timezone-tables'
import { asCoordinates, asRecord, asString, utcOffsetMinutesForTimezone } from './time-utils'

const PROCESS_TIMEOUT_MS = 4_000

type LocaleBase = {
  timezone: string | null
  regionCode: string | null
  systemLanguage: string | null
  systemLocale: string | null
}

function readLocaleBase(): LocaleBase {
  let timezone: string | null = null
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    timezone = null
  }
  try {
    if (app.isReady()) {
      return {
        timezone,
        regionCode: normalizeCountryCode(app.getLocaleCountryCode()),
        systemLanguage: app.getPreferredSystemLanguages()[0]?.trim() || null,
        systemLocale: app.getLocale()?.trim() || null
      }
    }
  } catch {
    // 应用未就绪时退回只有时区的结果。
  }
  return { timezone, regionCode: null, systemLanguage: null, systemLocale: null }
}

async function readSystemTimezone(): Promise<string | null> {
  try {
    const target = await readlink('/etc/localtime')
    const index = target.indexOf('/zoneinfo/')
    if (index !== -1) {
      const name = target
        .slice(index + 10)
        .replace(/^posix\/|^right\//, '')
        .trim()
      if (name) {
        return name
      }
    }
  } catch {
    // 忽略：macOS/Windows 不走这条路径。
  }
  if (process.platform === 'linux') {
    try {
      const value = (await readFile('/etc/timezone', 'utf8')).trim()
      if (value) {
        return value
      }
    } catch {
      // 忽略。
    }
  }
  return null
}

/** Muyu 的 macOS JXA 脚本：读定位服务开关、坐标、地区与首选语言（不弹权限框）。 */
const MAC_LOCATION_SCRIPT = `
ObjC.import("Foundation"); ObjC.import("CoreLocation");
const mgr = $.CLLocationManager.alloc.init;
const rawEnabled = mgr.locationServicesEnabled;
const enabled = typeof rawEnabled === "boolean" ? rawEnabled : null;
const auth = Number(mgr.authorizationStatus);
let coords = null;
if (enabled === true && (auth === 3 || auth === 4)) {
  const loc = mgr.location;
  if (loc && !loc.isNil()) coords = { latitude: Number(loc.coordinate.latitude), longitude: Number(loc.coordinate.longitude) };
}
const defs = $.NSUserDefaults.standardUserDefaults.persistentDomainForName($.NSGlobalDomain);
const dom = defs && !defs.isNil() ? ObjC.deepUnwrap(defs) : {};
const locale = $.NSLocale.currentLocale;
JSON.stringify({ enabled, coords, domCountry: dom.Country || null, nsCountry: ObjC.unwrap(locale.objectForKey($.NSLocaleCountryCode)) || null, appleLocale: dom.AppleLocale || null, nsLocaleId: ObjC.unwrap(locale.localeIdentifier) || null, langs: (Array.isArray(dom.AppleLanguages) && dom.AppleLanguages.length ? dom.AppleLanguages : ObjC.deepUnwrap($.NSLocale.preferredLanguages)) || [] });
`

async function collectDarwin(base: LocaleBase): Promise<MuyuLocalEnvironment> {
  const [rawTimezone, script] = await Promise.all([
    readSystemTimezone(),
    runProcess({
      program: '/usr/bin/osascript',
      args: ['-l', 'JavaScript', '-e', MAC_LOCATION_SCRIPT],
      timeoutMs: PROCESS_TIMEOUT_MS
    }).catch(() => null)
  ])
  let locationServicesState: MuyuLocationServicesState = 'unavailable'
  let coordinates: MuyuCoordinates | null = null
  let domCountry: string | null = null
  let nsCountry: string | null = null
  let appleLocale: string | null = null
  let preferredLanguage: string | null = null
  if (script && script.code === 0) {
    try {
      const parsed = asRecord(JSON.parse(script.stdout.trim()))
      if (parsed) {
        if (typeof parsed.enabled === 'boolean') {
          locationServicesState = parsed.enabled ? 'enabled' : 'disabled'
        }
        const coords = asRecord(parsed.coords)
        coordinates = coords ? asCoordinates(coords.latitude, coords.longitude) : null
        domCountry = normalizeCountryCode(asString(parsed.domCountry))
        nsCountry = normalizeCountryCode(asString(parsed.nsCountry))
        appleLocale = asString(parsed.appleLocale) ?? asString(parsed.nsLocaleId)
        preferredLanguage = Array.isArray(parsed.langs) ? asString(parsed.langs[0]) : null
      }
    } catch {
      // 脚本输出无法解析时保留 unavailable。
    }
  }
  const timezone = rawTimezone ?? base.timezone
  const utcOffsetMinutes =
    (timezone ? utcOffsetMinutesForTimezone(timezone) : null) ?? -new Date().getTimezoneOffset()
  return {
    platform: 'darwin',
    locationServicesState,
    timezone,
    rawTimezoneName: rawTimezone,
    utcOffsetMinutes,
    regionCode: domCountry ?? parseLocaleTag(appleLocale).region ?? nsCountry ?? base.regionCode,
    geolocationCountryCode: null,
    geolocationCoordinates: coordinates,
    systemLanguage: preferredLanguage ?? base.systemLanguage,
    systemLocale: appleLocale ?? base.systemLocale
  }
}

async function readRegistryValue(key: string, value: string): Promise<string | null> {
  const result = await runProcess({
    program: 'reg.exe',
    args: ['query', key, '/v', value],
    timeoutMs: PROCESS_TIMEOUT_MS
  }).catch(() => null)
  if (!result || result.code !== 0) {
    return null
  }
  for (const line of result.stdout.split(/\r?\n/)) {
    const match = RegExp(`^\\s*${value}\\s+REG_\\w+\\s+(.+)$`, 'i').exec(line)
    if (match?.[1]) {
      return match[1].trim()
    }
  }
  return null
}

async function collectWin32(base: LocaleBase): Promise<MuyuLocalEnvironment> {
  const geoKey = 'HKCU\\Control Panel\\International\\Geo'
  const [tzutil, machineLocation, userLocation, geoName, geoNation, localeName] = await Promise.all(
    [
      runProcess({ program: 'tzutil.exe', args: ['/g'], timeoutMs: PROCESS_TIMEOUT_MS }).catch(
        () => null
      ),
      readRegistryValue(
        'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
        'Value'
      ),
      readRegistryValue(
        'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
        'Value'
      ),
      readRegistryValue(geoKey, 'Name'),
      readRegistryValue(geoKey, 'Nation'),
      readRegistryValue('HKCU\\Control Panel\\International', 'LocaleName')
    ]
  )
  const rawTimezone =
    tzutil && tzutil.code === 0 && tzutil.stdout.trim() ? tzutil.stdout.trim() : null
  const timezone = windowsTimezoneToIana(rawTimezone) ?? base.timezone
  const utcOffsetMinutes =
    (timezone ? utcOffsetMinutesForTimezone(timezone) : null) ?? -new Date().getTimezoneOffset()
  let locationServicesState: MuyuLocationServicesState = 'unavailable'
  const machine = machineLocation?.toLowerCase() ?? null
  const user = userLocation?.toLowerCase() ?? null
  if (machine === 'deny' || user === 'deny') {
    locationServicesState = 'disabled'
  } else if (machine === 'allow' || user === 'allow') {
    locationServicesState = 'enabled'
  }
  return {
    platform: 'win32',
    locationServicesState,
    timezone,
    rawTimezoneName: rawTimezone,
    utcOffsetMinutes,
    regionCode:
      normalizeCountryCode(geoName) ?? (geoNation === '45' ? 'CN' : null) ?? base.regionCode,
    geolocationCountryCode: null,
    geolocationCoordinates: null,
    systemLanguage: base.systemLanguage ?? localeName,
    systemLocale: localeName ?? base.systemLocale
  }
}

async function readLinuxLocaleFile(): Promise<string | null> {
  for (const file of ['/etc/locale.conf', '/etc/default/locale']) {
    try {
      const content = await readFile(file, 'utf8')
      const match = /^LANG=["']?([^"'\r\n]+)["']?/m.exec(content)
      if (match?.[1]?.trim()) {
        return match[1].trim()
      }
    } catch {
      // 继续下一个文件。
    }
  }
  return null
}

async function collectLinux(base: LocaleBase): Promise<MuyuLocalEnvironment> {
  const [rawTimezone, localeFile, gsettings, geoclue] = await Promise.all([
    readSystemTimezone(),
    readLinuxLocaleFile(),
    runProcess({
      program: 'gsettings',
      args: ['get', 'org.gnome.system.location', 'enabled'],
      timeoutMs: PROCESS_TIMEOUT_MS
    }).catch(() => null),
    runProcess({
      program: 'systemctl',
      args: ['is-active', 'geoclue.service'],
      timeoutMs: PROCESS_TIMEOUT_MS
    }).catch(() => null)
  ])
  let locationServicesState: MuyuLocationServicesState = 'disabled'
  const gsettingsValue = gsettings?.code === 0 ? gsettings.stdout.trim().toLowerCase() : null
  const geoclueValue = geoclue ? geoclue.stdout.trim().toLowerCase() : null
  if (gsettingsValue === 'true' || geoclueValue === 'active') {
    locationServicesState = 'enabled'
  } else if (gsettingsValue === null && !geoclueValue) {
    locationServicesState = 'unavailable'
  }
  const systemLocale =
    localeFile ??
    process.env.LC_ALL?.trim() ??
    process.env.LC_MESSAGES?.trim() ??
    process.env.LANG?.trim() ??
    null
  const timezone = rawTimezone ?? base.timezone
  const utcOffsetMinutes =
    (timezone ? utcOffsetMinutesForTimezone(timezone) : null) ?? -new Date().getTimezoneOffset()
  return {
    platform: 'linux',
    locationServicesState,
    timezone,
    rawTimezoneName: rawTimezone,
    utcOffsetMinutes,
    regionCode: parseLocaleTag(systemLocale).region ?? base.regionCode,
    geolocationCountryCode: null,
    geolocationCoordinates: null,
    systemLanguage: localeFile ?? base.systemLanguage ?? systemLocale,
    systemLocale: systemLocale ?? base.systemLocale
  }
}

export async function collectLocalEnvironment(
  route?: MuyuEnvironmentRoute
): Promise<MuyuLocalEnvironment> {
  const base = readLocaleBase()
  const collected =
    process.platform === 'darwin'
      ? collectDarwin(base)
      : process.platform === 'win32'
        ? collectWin32(base)
        : collectLinux(base)
  const [environment, externalClaudeDesktopRunning, conflicts] = await Promise.all([
    collected,
    detectExternalClaudeDesktop(),
    shellProxyConflicts(route)
  ])
  return { ...environment, externalClaudeDesktopRunning, ...conflicts }
}

export function isIpLiteral(value: string): boolean {
  return isIP(value) !== 0
}

export function countryCodeFromName(name: string | null): string | null {
  return countryNameToIso2(name)
}

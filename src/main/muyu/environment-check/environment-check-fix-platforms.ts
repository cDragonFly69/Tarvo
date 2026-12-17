/**
 * 各平台的一键修复写入动作：macOS defaults/osascript，Windows reg/tzutil，Linux gsettings/timedatectl/localectl。
 */
import type { MuyuEnvironmentCheckItemId } from '../../../shared/muyu/environment-check/environment-check-types'
import type { MuyuTargetLocale } from '../../../shared/muyu/environment-check/target-locale'
import type { MuyuProcessRunner } from './environment-check-backup-model'
import type { MuyuProcessResult } from './run-process'
import { REGION_TO_NATION_CODE, ianaTimezoneToWindows } from './timezone-tables'

const FIX_TIMEOUT_MS = 8_000
const ADMIN_FIX_TIMEOUT_MS = 60_000

export type EnvironmentFixPlatformResult = {
  cancelledByUser: boolean
  requiresLogoutOrRestart: boolean
  appliedItemIds: MuyuEnvironmentCheckItemId[]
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

type PlatformRun = MuyuProcessRunner
type PlatformEnv = Record<string, string | undefined>

export async function applyDarwinFixes(input: {
  fixRegion: boolean
  fixLanguage: boolean
  fixTimezone: boolean
  targetLocale: MuyuTargetLocale | null
  targetTimezone: string | null
  run: PlatformRun
  env: PlatformEnv
}): Promise<EnvironmentFixPlatformResult> {
  const { fixRegion, fixLanguage, fixTimezone, targetLocale, targetTimezone, run, env } = input
  let cancelledByUser = false
  let requiresLogoutOrRestart = false
  const applied = new Set<MuyuEnvironmentCheckItemId>()
  if ((fixRegion || fixLanguage) && targetLocale) {
    const localeResult = await run({
      program: '/usr/bin/defaults',
      args: ['write', 'NSGlobalDomain', 'AppleLocale', targetLocale.appleLocale],
      timeoutMs: FIX_TIMEOUT_MS
    }).catch(() => null)
    const countryResult = await run({
      program: '/usr/bin/defaults',
      args: ['write', 'NSGlobalDomain', 'Country', targetLocale.country],
      timeoutMs: FIX_TIMEOUT_MS
    }).catch(() => null)
    if (localeResult?.code === 0 || countryResult?.code === 0) {
      applied.add(fixRegion ? 'location-match' : 'system-language')
    }
  }
  if (fixLanguage && targetLocale) {
    const result = await run({
      program: '/usr/bin/defaults',
      args: ['write', 'NSGlobalDomain', 'AppleLanguages', '-array', targetLocale.appleLanguageTag],
      timeoutMs: FIX_TIMEOUT_MS
    }).catch(() => null)
    if (result?.code === 0) {
      requiresLogoutOrRestart = true
      applied.add('system-language')
    }
  }
  if (fixTimezone && targetTimezone) {
    const script = `do shell script "/usr/sbin/systemsetup -settimezone ${targetTimezone} >/dev/null 2>&1 || /bin/ln -sf /usr/share/zoneinfo/${targetTimezone} /etc/localtime" with administrator privileges`
    const result = await run({
      program: '/usr/bin/osascript',
      args: ['-e', script],
      timeoutMs: ADMIN_FIX_TIMEOUT_MS
    }).catch(() => null)
    if (result && result.code === 0) {
      env.TZ = targetTimezone
      applied.add('timezone')
    } else if (looksCancelled(result)) {
      cancelledByUser = true
    }
  }
  return { cancelledByUser, requiresLogoutOrRestart, appliedItemIds: [...applied] }
}

export async function applyWindowsFixes(input: {
  fixRegion: boolean
  fixLocationServices: boolean
  fixTimezone: boolean
  locationServiceItems: MuyuEnvironmentCheckItemId[]
  targetLocale: MuyuTargetLocale | null
  targetTimezone: string | null
  run: PlatformRun
  env: PlatformEnv
}): Promise<EnvironmentFixPlatformResult> {
  const {
    fixRegion,
    fixLocationServices,
    fixTimezone,
    locationServiceItems,
    targetLocale,
    targetTimezone,
    run,
    env
  } = input
  let cancelledByUser = false
  let requiresLogoutOrRestart = false
  const applied = new Set<MuyuEnvironmentCheckItemId>()
  if (fixLocationServices) {
    const result = await run({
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
    if (result?.code === 0) {
      for (const itemId of locationServiceItems) {
        applied.add(itemId)
      }
    }
  }
  if (fixRegion && targetLocale) {
    const nameResult = await run({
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
    const nationResult = await run({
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
    if (nameResult?.code === 0 || nationResult?.code === 0) {
      applied.add('location-match')
    }
  }
  if (fixTimezone && targetTimezone) {
    const windowsZone = ianaTimezoneToWindows(targetTimezone)
    if (windowsZone) {
      const result = await run({
        program: 'tzutil.exe',
        args: ['/s', windowsZone],
        timeoutMs: FIX_TIMEOUT_MS
      }).catch(() => null)
      if (result?.code === 0) {
        env.TZ = targetTimezone
        applied.add('timezone')
      }
    }
  }
  return { cancelledByUser, requiresLogoutOrRestart, appliedItemIds: [...applied] }
}

export async function applyLinuxFixes(input: {
  fixRegion: boolean
  fixLanguage: boolean
  fixLocationServices: boolean
  fixTimezone: boolean
  locationServiceItems: MuyuEnvironmentCheckItemId[]
  targetLocale: MuyuTargetLocale | null
  targetTimezone: string | null
  run: PlatformRun
  env: PlatformEnv
}): Promise<EnvironmentFixPlatformResult> {
  const {
    fixRegion,
    fixLanguage,
    fixLocationServices,
    fixTimezone,
    locationServiceItems,
    targetLocale,
    targetTimezone,
    run,
    env
  } = input
  let cancelledByUser = false
  let requiresLogoutOrRestart = false
  const applied = new Set<MuyuEnvironmentCheckItemId>()
  if (fixLocationServices) {
    const result = await run({
      program: 'gsettings',
      args: ['set', 'org.gnome.system.location', 'enabled', 'false'],
      timeoutMs: FIX_TIMEOUT_MS
    }).catch(() => null)
    if (result?.code === 0) {
      for (const itemId of locationServiceItems) {
        applied.add(itemId)
      }
    }
  }
  if (fixTimezone && targetTimezone) {
    const result = await run({
      program: 'timedatectl',
      args: ['set-timezone', targetTimezone],
      timeoutMs: ADMIN_FIX_TIMEOUT_MS
    }).catch(() => null)
    if (result?.code === 0) {
      env.TZ = targetTimezone
      applied.add('timezone')
    } else if (looksCancelled(result)) {
      cancelledByUser = true
    }
  }
  if ((fixRegion || fixLanguage) && targetLocale) {
    const result = await run({
      program: 'localectl',
      args: ['set-locale', `LANG=${targetLocale.posixLocale}`],
      timeoutMs: ADMIN_FIX_TIMEOUT_MS
    }).catch(() => null)
    if (result?.code === 0) {
      env.LANG = targetLocale.posixLocale
      requiresLogoutOrRestart = true
      if (fixRegion) {
        applied.add('location-match')
      }
      if (fixLanguage) {
        applied.add('system-language')
      }
    } else if (looksCancelled(result)) {
      cancelledByUser = true
    }
  }
  return { cancelledByUser, requiresLogoutOrRestart, appliedItemIds: [...applied] }
}

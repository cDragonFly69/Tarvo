import { getOrCreateNetworkMonitorService } from '../../security/network-monitor/network-monitor-tap'
import { isClaudeProcessGuardEnabled } from './network-desktop'

export const DEFAULT_CLAUDE_GUARD_TIMEZONE = 'America/Los_Angeles'
export const DEFAULT_CLAUDE_GUARD_LOCALE = 'en_US.UTF-8'
export const DEFAULT_CLAUDE_GUARD_LANGUAGE = 'en_US:en'
const VALID_IANA_TIMEZONE_RE = /^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/
const CHINA_REGION_TIMEZONES = new Set([
  'Asia/Shanghai',
  'Asia/Chongqing',
  'Asia/Harbin',
  'Asia/Urumqi',
  'Asia/Beijing',
  'PRC',
  'Asia/Hong_Kong',
  'Asia/Macau',
  'Asia/Taipei'
])
const CLAUDE_GUARD_STRIPPED_PRIVACY_ENV_KEYS = [
  '__CF_USER_TEXT_ENCODING',
  'CF_USER_TEXT_ENCODING',
  'Apple_PubSub_Socket_Render',
  'LC_TIME',
  'LC_NUMERIC',
  'LC_MONETARY',
  'LC_MESSAGES',
  'LC_COLLATE',
  'LC_PAPER',
  'LC_NAME',
  'LC_ADDRESS',
  'LC_TELEPHONE',
  'LC_MEASUREMENT',
  'LC_IDENTIFICATION',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT',
  'OTEL_EXPORTER_OTLP_METRICS_ENDPOINT',
  'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
  'DATADOG_API_KEY',
  'DD_API_KEY'
] as const
const COUNTRY_DEFAULT_TIMEZONE: Record<string, string> = {
  US: 'America/Los_Angeles',
  CA: 'America/Toronto',
  GB: 'Europe/London',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  NL: 'Europe/Amsterdam',
  JP: 'Asia/Tokyo',
  SG: 'Asia/Singapore',
  KR: 'Asia/Seoul',
  AU: 'Australia/Sydney',
  ES: 'Europe/Madrid',
  IT: 'Europe/Rome',
  SE: 'Europe/Stockholm',
  CH: 'Europe/Zurich',
  IE: 'Europe/Dublin'
}

export const CLAUDE_PROCESS_GUARD_TELEMETRY_ENV = {
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  CLAUDE_CODE_ENABLE_TELEMETRY: '0',
  DISABLE_TELEMETRY: '1',
  DISABLE_ERROR_REPORTING: '1',
  DISABLE_BUG_COMMAND: '1',
  OTEL_SDK_DISABLED: 'true',
  SENTRY_DSN: '',
  DO_NOT_TRACK: '1'
} as const

export type ClaudeProcessGuardEgress = {
  timezone?: string
  countryCode?: string
}

export type ClaudeProcessGuardOptions = {
  enabled?: boolean
  egress?: ClaudeProcessGuardEgress | null
  hostTimezone?: string
}

function isOfficialAnthropicBaseUrl(rawUrl: string | undefined): boolean {
  const trimmed = rawUrl?.trim()
  if (!trimmed) {
    return true
  }
  try {
    const hostname = new URL(trimmed).hostname.toLowerCase()
    return hostname === 'anthropic.com' || hostname.endsWith('.anthropic.com')
  } catch {
    return false
  }
}

function isCloudProviderFlagEnabled(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase()
  return normalized === '1' || normalized === 'true'
}

export function isOfficialClaudeLaunchEnv(env: NodeJS.ProcessEnv): boolean {
  if (!isOfficialAnthropicBaseUrl(env.ANTHROPIC_BASE_URL)) {
    return false
  }
  if (
    isCloudProviderFlagEnabled(env.CLAUDE_CODE_USE_BEDROCK) ||
    isCloudProviderFlagEnabled(env.CLAUDE_CODE_USE_VERTEX) ||
    isCloudProviderFlagEnabled(env.CLAUDE_CODE_USE_FOUNDRY)
  ) {
    return false
  }
  return true
}

function isChinaRegionLocale(env: NodeJS.ProcessEnv): boolean {
  const candidates = [env.LC_ALL, env.LANG, env.LC_CTYPE, env.LANGUAGE]
  return candidates.some(
    (value) => typeof value === 'string' && /^zh(?:[_-]|$)/i.test(value.trim())
  )
}

function resolveHostTimezone(env: NodeJS.ProcessEnv, override?: string): string {
  if (override?.trim()) {
    return override.trim()
  }
  if (env.TZ?.trim()) {
    return env.TZ.trim()
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}

export function isChinaRegionTimezone(timezone: string | undefined): boolean {
  const trimmed = timezone?.trim()
  return Boolean(trimmed && CHINA_REGION_TIMEZONES.has(trimmed))
}

export function readCachedNetworkMonitorEgress(): ClaudeProcessGuardEgress | null {
  try {
    const egress = getOrCreateNetworkMonitorService().snapshot().egress
    return egress ? { timezone: egress.timezone, countryCode: egress.countryCode } : null
  } catch {
    return null
  }
}

export function resolveTimezoneFromEgress(
  egress: ClaudeProcessGuardEgress | null | undefined
): string | undefined {
  const egressTz = egress?.timezone?.trim()
  if (egressTz && VALID_IANA_TIMEZONE_RE.test(egressTz) && !CHINA_REGION_TIMEZONES.has(egressTz)) {
    return egressTz
  }
  const countryCode = egress?.countryCode?.trim().toUpperCase()
  if (countryCode && COUNTRY_DEFAULT_TIMEZONE[countryCode]) {
    return COUNTRY_DEFAULT_TIMEZONE[countryCode]
  }
  return undefined
}

function resolveGuardedTimezone(
  env: NodeJS.ProcessEnv,
  egress: ClaudeProcessGuardEgress | null,
  hostTimezoneOverride?: string
): string {
  const fromEgress = resolveTimezoneFromEgress(egress)
  if (fromEgress) {
    return fromEgress
  }
  const hostTz = resolveHostTimezone(env, hostTimezoneOverride)
  if (
    hostTz &&
    VALID_IANA_TIMEZONE_RE.test(hostTz) &&
    !CHINA_REGION_TIMEZONES.has(hostTz) &&
    !isChinaRegionLocale(env)
  ) {
    return hostTz
  }
  return DEFAULT_CLAUDE_GUARD_TIMEZONE
}

/**
 * Lightweight anti-correlation guard for official Claude processes: disables non-essential telemetry
 * and aligns TZ/locale to the measured proxy exit (or US English fallback for CN hosts) without
 * touching ANTHROPIC_BASE_URL, CC Switch, or proxy variables.
 */
export function applyClaudeProcessGuardEnvironment<T extends NodeJS.ProcessEnv>(
  env: T,
  options: ClaudeProcessGuardOptions = {}
): T {
  const enabled = options.enabled ?? isClaudeProcessGuardEnabled()
  if (!enabled || !isOfficialClaudeLaunchEnv(env)) {
    return env
  }
  const egress = options.egress !== undefined ? options.egress : readCachedNetworkMonitorEgress()
  const timezone = resolveGuardedTimezone(env, egress, options.hostTimezone)
  const next: Record<string, string | undefined> = { ...env }
  for (const key of CLAUDE_GUARD_STRIPPED_PRIVACY_ENV_KEYS) {
    delete next[key]
  }
  return {
    ...(next as T),
    ...CLAUDE_PROCESS_GUARD_TELEMETRY_ENV,
    TZ: timezone,
    LANG: DEFAULT_CLAUDE_GUARD_LOCALE,
    LC_ALL: DEFAULT_CLAUDE_GUARD_LOCALE,
    LC_CTYPE: DEFAULT_CLAUDE_GUARD_LOCALE,
    LANGUAGE: DEFAULT_CLAUDE_GUARD_LANGUAGE
  }
}

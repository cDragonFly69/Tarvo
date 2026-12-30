import type { NetworkEgressNetworkType } from '../../../shared/security/network-monitor-types'
import { asCoordinatePair } from './network-egress-coords'
import type { EgressSignals } from './network-egress-grade'

export type EgressSourceId =
  | 'ipinfo'
  | 'ipguide'
  | 'ipwhois'
  | 'ipquery'
  | 'ipapi_com'
  | 'ipsb'
  | 'ipapi_co'

export type EgressSourceEndpoint = {
  id: EgressSourceId
  url: string
}

export const SECONDARY_CONCURRENT_SOURCES: readonly EgressSourceEndpoint[] = [
  { id: 'ipguide', url: 'https://ip.guide/' },
  { id: 'ipinfo', url: 'https://ipinfo.io/json' },
  { id: 'ipwhois', url: 'https://ipwho.is/' },
  { id: 'ipquery', url: 'https://api.ipquery.io/?format=json' },
  {
    id: 'ipapi_com',
    url: 'http://ip-api.com/json/?fields=status,country,countryCode,regionName,city,lat,lon,query,isp,org,as,hosting,proxy,timezone,reverse'
  }
] as const

export const FALLBACK_EGRESS_SOURCES: readonly EgressSourceEndpoint[] = [
  { id: 'ipsb', url: 'https://api.ip.sb/geoip' },
  { id: 'ipapi_co', url: 'https://ipapi.co/json/' }
] as const

const NETWORK_TYPES = new Set<NetworkEgressNetworkType>([
  'isp',
  'hosting',
  'business',
  'education',
  'government',
  'banking',
  'unknown'
])

let englishCountryNameToCode: Map<string, string> | null = null

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function countryCodeFromEnglishName(name: string | undefined): string | undefined {
  const normalized = name?.trim().toLowerCase()
  if (!normalized) {
    return undefined
  }
  if (!englishCountryNameToCode) {
    englishCountryNameToCode = new Map<string, string>()
    try {
      const display = new Intl.DisplayNames(['en'], { type: 'region' })
      for (let i = 65; i <= 90; i++) {
        for (let j = 65; j <= 90; j++) {
          const code = String.fromCharCode(i, j)
          const label = display.of(code)
          if (label && label !== code) {
            englishCountryNameToCode.set(label.toLowerCase(), code)
          }
        }
      }
    } catch {
      // Ignore if Intl.DisplayNames is unavailable.
    }
    englishCountryNameToCode.set('united states', 'US')
    englishCountryNameToCode.set('united states of america', 'US')
    englishCountryNameToCode.set('united kingdom', 'GB')
    englishCountryNameToCode.set('south korea', 'KR')
    englishCountryNameToCode.set('russia', 'RU')
    englishCountryNameToCode.set('taiwan', 'TW')
    englishCountryNameToCode.set('hong kong', 'HK')
    englishCountryNameToCode.set('macao', 'MO')
  }
  return englishCountryNameToCode.get(normalized)
}

export function asCountryCode(value: unknown): string | undefined {
  const raw = asNonEmptyString(value)
  if (!raw) {
    return undefined
  }
  if (/^[A-Za-z]{2}$/.test(raw)) {
    return raw.toUpperCase()
  }
  return countryCodeFromEnglishName(raw)
}

export function normalizeNetworkType(value: unknown): NetworkEgressNetworkType | undefined {
  const raw = asNonEmptyString(value)?.toLowerCase()
  if (!raw) {
    return undefined
  }
  return NETWORK_TYPES.has(raw as NetworkEgressNetworkType)
    ? (raw as NetworkEgressNetworkType)
    : 'unknown'
}

export function stripAsnPrefix(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }
  const stripped = value.replace(/^AS\d+\s+/i, '').trim()
  if (stripped) {
    return stripped
  }
  return /^AS\d+$/i.test(value.trim()) ? undefined : value.trim()
}

export function normalizeCarrierDomain(value: unknown): string | undefined {
  const raw = asNonEmptyString(value)
  if (!raw) {
    return undefined
  }
  const cleaned = raw
    .replace(/^https?:\/\//i, '')
    .replace(/^\/\//, '')
    .split('/')[0]
    ?.trim()
    .toLowerCase()
  return cleaned || undefined
}

export function formatAsnValue(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return `AS${value}`
  }
  const raw = asNonEmptyString(value)
  if (!raw) {
    return undefined
  }
  const match = /^(?:AS)?(\d+)\b/i.exec(raw)
  return match ? `AS${match[1]}` : undefined
}

export function collectAbuseList(payload: Record<string, unknown>): string[] {
  const list: string[] = []
  if (payload.is_abuser === true) {
    list.push('abuser')
  }
  if (payload.is_tor === true) {
    list.push('tor')
  }
  if (payload.is_bogon === true) {
    list.push('bogon')
  }
  if (payload.is_crawler === true) {
    list.push('crawler')
  }
  return list
}

export function parseIpGuidePayload(payload: Record<string, unknown>): EgressSignals | null {
  const ip = asNonEmptyString(payload.ip)
  const location = asRecord(payload.location)
  const network = asRecord(payload.network)
  const asObj = asRecord(network?.autonomous_system)
  const asnCountryCode = asCountryCode(asObj?.country)
  const countryCode =
    asCountryCode(location?.country_code) ?? asCountryCode(location?.country) ?? asnCountryCode
  if (!ip || !countryCode) {
    return null
  }
  const countryName = asNonEmptyString(location?.country)
  const city = asNonEmptyString(location?.city)
  const region = asNonEmptyString(location?.region) ?? asNonEmptyString(location?.state)
  const timezone = asNonEmptyString(location?.timezone)
  const routeCidr = asNonEmptyString(network?.cidr)
  const asn = formatAsnValue(asObj?.asn)
  const asnOrg = stripAsnPrefix(
    asNonEmptyString(asObj?.organization) ?? asNonEmptyString(asObj?.name)
  )
  const org = asnOrg
  return {
    ip,
    countryCode,
    ...(countryName ? { countryName } : {}),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...asCoordinatePair(location?.latitude, location?.longitude),
    ...(org ? { org } : {}),
    ...(asn ? { asn } : {}),
    ...(asnOrg ? { asnOrg } : {}),
    ...(routeCidr ? { routeCidr } : {}),
    ...(timezone ? { timezone } : {}),
    ...(asnCountryCode ? { registeredCountryCode: asnCountryCode, asnCountryCode } : {})
  }
}

export function parseIpWhoIsPayload(payload: Record<string, unknown>): EgressSignals | null {
  const ip = asNonEmptyString(payload.ip)
  const countryCode = asCountryCode(payload.country_code) ?? asCountryCode(payload.country)
  if (!ip || !countryCode) {
    return null
  }
  const countryName = asNonEmptyString(payload.country)
  const city = asNonEmptyString(payload.city)
  const region = asNonEmptyString(payload.region)
  const tzObj = asRecord(payload.timezone)
  const timezone = asNonEmptyString(tzObj?.id) ?? asNonEmptyString(payload.timezone)
  const conn = asRecord(payload.connection)
  const asn = formatAsnValue(conn?.asn)
  const isp = asNonEmptyString(conn?.isp)
  const asnOrg = stripAsnPrefix(asNonEmptyString(conn?.org)) ?? isp
  const org = asnOrg ?? isp
  const carrierName = isp ?? org
  const carrierDomain = normalizeCarrierDomain(conn?.domain)
  return {
    ip,
    countryCode,
    ...(countryName ? { countryName } : {}),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...asCoordinatePair(payload.latitude, payload.longitude),
    ...(org ? { org } : {}),
    ...(carrierName ? { carrierName } : {}),
    ...(carrierDomain ? { carrierDomain } : {}),
    ...(isp ? { isp } : {}),
    ...(asn ? { asn } : {}),
    ...(asnOrg ? { asnOrg } : {}),
    ...(timezone ? { timezone } : {})
  }
}

export function ipsMismatch(a: string | undefined, b: string | undefined): boolean {
  const left = a?.trim().toLowerCase()
  const right = b?.trim().toLowerCase()
  return Boolean(left && right && left !== right)
}

export function mergeSupplementalRegistrySignals(
  primary: EgressSignals,
  supplement: EgressSignals | null
): EgressSignals {
  if (!supplement || ipsMismatch(primary.ip, supplement.ip)) {
    return primary
  }
  const registeredCountryCode =
    primary.registeredCountryCode ??
    primary.companyCountryCode ??
    primary.asnCountryCode ??
    supplement.countryCode
  const hosting = primary.hosting ?? supplement.hosting
  const proxy = primary.proxy ?? supplement.proxy
  const networkType =
    primary.networkType ??
    (typeof supplement.hosting === 'boolean' ? (supplement.hosting ? 'hosting' : 'isp') : undefined)
  return {
    ...primary,
    ...(registeredCountryCode ? { registeredCountryCode } : {}),
    ...(!primary.isp && supplement.isp ? { isp: supplement.isp } : {}),
    ...(!primary.org && supplement.org ? { org: supplement.org } : {}),
    ...(networkType ? { networkType } : {}),
    ...(typeof hosting === 'boolean' ? { hosting } : {}),
    ...(typeof proxy === 'boolean' ? { proxy } : {})
  }
}

export function parseIpQueryPayload(payload: Record<string, unknown>): EgressSignals | null {
  const ip = asNonEmptyString(payload.ip)
  const location = asRecord(payload.location)
  const countryCode = asCountryCode(location?.country_code) ?? asCountryCode(location?.country)
  if (!ip || !countryCode) {
    return null
  }
  const countryName = asNonEmptyString(location?.country)
  const city = asNonEmptyString(location?.city)
  const region = asNonEmptyString(location?.state) ?? asNonEmptyString(location?.region)
  const coords = asCoordinatePair(location?.latitude, location?.longitude)
  const timezone = asNonEmptyString(location?.timezone)
  const ispObj = asRecord(payload.isp)
  const asn = formatAsnValue(ispObj?.asn)
  const isp = asNonEmptyString(ispObj?.isp)
  const asnOrg = stripAsnPrefix(asNonEmptyString(ispObj?.org)) ?? isp
  const org = asnOrg ?? isp
  const carrierName = isp ?? org
  const risk = asRecord(payload.risk)
  const hosting = typeof risk?.is_datacenter === 'boolean' ? risk.is_datacenter : undefined
  const proxy =
    typeof risk?.is_proxy === 'boolean' || typeof risk?.is_vpn === 'boolean'
      ? Boolean(risk?.is_proxy || risk?.is_vpn)
      : undefined
  const abuseList = risk ? collectAbuseList(risk) : []
  const networkType: NetworkEgressNetworkType | undefined =
    typeof hosting === 'boolean' ? (hosting ? 'hosting' : 'isp') : undefined
  return {
    ip,
    countryCode,
    ...(countryName ? { countryName } : {}),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...(coords ? coords : {}),
    ...(org ? { org } : {}),
    ...(carrierName ? { carrierName } : {}),
    ...(networkType ? { networkType } : {}),
    ...(isp ? { isp } : {}),
    ...(asn ? { asn } : {}),
    ...(asnOrg ? { asnOrg } : {}),
    ...(timezone ? { timezone } : {}),
    abuseList,
    ...(typeof hosting === 'boolean' ? { hosting } : {}),
    ...(typeof proxy === 'boolean' ? { proxy } : {})
  }
}

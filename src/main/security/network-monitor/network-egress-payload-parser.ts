import type { NetworkEgressNetworkType } from '../../../shared/security/network-monitor-types'
import type { EgressSignals } from './network-egress-grade'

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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asNonEmptyString(value: unknown): string | undefined {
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

function asCountryCode(value: unknown): string | undefined {
  const raw = asNonEmptyString(value)
  if (!raw) {
    return undefined
  }
  if (/^[A-Za-z]{2}$/.test(raw)) {
    return raw.toUpperCase()
  }
  return countryCodeFromEnglishName(raw)
}

function normalizeNetworkType(value: unknown): NetworkEgressNetworkType | undefined {
  const raw = asNonEmptyString(value)?.toLowerCase()
  if (!raw) {
    return undefined
  }
  return NETWORK_TYPES.has(raw as NetworkEgressNetworkType)
    ? (raw as NetworkEgressNetworkType)
    : 'unknown'
}

function formatAsnValue(value: unknown): string | undefined {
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

function collectAbuseList(payload: Record<string, unknown>): string[] {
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

function parseIpApiIsPayload(payload: Record<string, unknown>): EgressSignals | null {
  const ip = asNonEmptyString(payload.ip)
  const location = asRecord(payload.location)
  const company = asRecord(payload.company)
  const asnObj = asRecord(payload.asn)
  const countryCode = asCountryCode(location?.country_code) ?? asCountryCode(location?.country)
  if (!ip || !countryCode) {
    return null
  }
  const countryName = asNonEmptyString(location?.country)
  const city = asNonEmptyString(location?.city)
  const region = asNonEmptyString(location?.state) ?? asNonEmptyString(location?.region)
  const timezone = asNonEmptyString(location?.timezone)
  const carrierName = asNonEmptyString(company?.name)
  const carrierDomain = asNonEmptyString(company?.domain)
  const networkType = normalizeNetworkType(company?.type ?? asnObj?.type)
  const asn = formatAsnValue(asnObj?.asn)
  const asnOrg = asNonEmptyString(asnObj?.org) ?? asNonEmptyString(asnObj?.descr)
  const routeCidr = asNonEmptyString(asnObj?.route)
  const hostname = asNonEmptyString(payload.reverse) ?? null
  const asnCountryCode = asCountryCode(asnObj?.country)
  const companyCountryCode = asCountryCode(company?.country)
  const registeredCountryCode =
    (companyCountryCode && companyCountryCode !== countryCode ? companyCountryCode : undefined) ??
    (asnCountryCode && asnCountryCode !== countryCode ? asnCountryCode : undefined) ??
    companyCountryCode ??
    asnCountryCode
  const abuseList = collectAbuseList(payload)
  const hosting =
    typeof payload.is_datacenter === 'boolean'
      ? payload.is_datacenter
      : networkType === 'hosting'
        ? true
        : undefined
  const proxy =
    typeof payload.is_proxy === 'boolean' || typeof payload.is_vpn === 'boolean'
      ? Boolean(payload.is_proxy || payload.is_vpn)
      : undefined
  const org = carrierName ?? asnOrg

  return {
    ip,
    countryCode,
    ...(countryName ? { countryName } : {}),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...(org ? { org } : {}),
    ...(carrierName ? { carrierName } : {}),
    ...(carrierDomain ? { carrierDomain } : {}),
    ...(networkType ? { networkType } : {}),
    ...(asn ? { asn } : {}),
    ...(asnOrg ? { asnOrg } : {}),
    ...(routeCidr ? { routeCidr } : {}),
    hostname,
    ...(timezone ? { timezone } : {}),
    abuseList,
    ...(registeredCountryCode ? { registeredCountryCode } : {}),
    ...(asnCountryCode ? { asnCountryCode } : {}),
    ...(companyCountryCode ? { companyCountryCode } : {}),
    ...(typeof hosting === 'boolean' ? { hosting } : {}),
    ...(typeof proxy === 'boolean' ? { proxy } : {})
  }
}

export function parseExitPayload(payload: Record<string, unknown>): EgressSignals | null {
  if (payload.status === 'fail' || typeof payload.error === 'string') {
    return null
  }
  if (asRecord(payload.location) || asRecord(payload.company) || asRecord(payload.asn)) {
    return parseIpApiIsPayload(payload)
  }
  const rawIp = asNonEmptyString(payload.ip) ?? asNonEmptyString(payload.query)
  const countryCode =
    asCountryCode(payload.country_code) ??
    asCountryCode(payload.countryCode) ??
    asCountryCode(payload.country)
  if (!rawIp || !countryCode) {
    return null
  }
  const rawOrg = asNonEmptyString(payload.org) ?? asNonEmptyString(payload.company)
  const rawAs = asNonEmptyString(payload.as) ?? asNonEmptyString(payload.asn)
  const asnMatch = /^(AS\d+)\b(?:\s+(.+))?$/i.exec(rawAs ?? rawOrg ?? '')
  const asn = asnMatch ? asnMatch[1]!.toUpperCase() : undefined
  // Strip leading "AS12345 " from ipinfo-style org strings when present.
  const org = rawOrg ? rawOrg.replace(/^AS\d+\s+/i, '').trim() || rawOrg : undefined
  const asnOrg = asnMatch?.[2]?.trim() || org
  const city = asNonEmptyString(payload.city)
  const region = asNonEmptyString(payload.regionName) ?? asNonEmptyString(payload.region)
  const isp = asNonEmptyString(payload.isp)
  const carrierName = asNonEmptyString(payload.company) ?? isp ?? org
  const hostname = asNonEmptyString(payload.reverse) ?? asNonEmptyString(payload.hostname) ?? null
  const timezone = asNonEmptyString(payload.timezone)
  const abuseList = collectAbuseList(payload)
  const hosting =
    typeof payload.hosting === 'boolean'
      ? payload.hosting
      : typeof payload.is_datacenter === 'boolean'
        ? payload.is_datacenter
        : undefined
  const proxy =
    typeof payload.proxy === 'boolean'
      ? payload.proxy
      : typeof payload.is_proxy === 'boolean' || typeof payload.is_vpn === 'boolean'
        ? Boolean(payload.is_proxy || payload.is_vpn)
        : undefined
  const networkType: NetworkEgressNetworkType | undefined =
    typeof hosting === 'boolean' ? (hosting ? 'hosting' : 'isp') : undefined
  const countryName =
    asNonEmptyString(payload.country_name) ??
    (asNonEmptyString(payload.country) && !/^[A-Za-z]{2}$/.test(String(payload.country).trim())
      ? asNonEmptyString(payload.country)
      : undefined)
  return {
    ip: rawIp,
    countryCode,
    ...(countryName ? { countryName } : {}),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...(org ? { org } : {}),
    ...(carrierName ? { carrierName } : {}),
    ...(networkType ? { networkType } : {}),
    ...(isp ? { isp } : {}),
    ...(asn ? { asn } : {}),
    ...(asnOrg ? { asnOrg } : {}),
    hostname,
    ...(timezone ? { timezone } : {}),
    abuseList,
    ...(typeof hosting === 'boolean' ? { hosting } : {}),
    ...(typeof proxy === 'boolean' ? { proxy } : {})
  }
}

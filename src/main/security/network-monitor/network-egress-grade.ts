import type {
  NetworkEgress,
  NetworkEgressGrade,
  NetworkEgressNetworkType,
  NetworkExitKind
} from '../../../shared/security/network-monitor-types'
import {
  countryCodeFromCarrierDomain,
  countryNameByCode,
  countryNameFromCode,
  normalizeTwoLetterCountry
} from './network-egress-country'

export { countryCodeFromCarrierDomain, countryNameByCode, countryNameFromCode }

export type EgressSignals = {
  ip?: string
  countryCode?: string
  countryName?: string
  city?: string
  region?: string
  latitude?: number
  longitude?: number
  org?: string
  carrierName?: string
  carrierDomain?: string
  networkType?: NetworkEgressNetworkType
  isp?: string
  asn?: string
  asnOrg?: string
  routeCidr?: string
  hostname?: string | null
  timezone?: string
  abuseList?: string[]
  registeredCountryCode?: string
  asnCountryCode?: string
  companyCountryCode?: string
  hosting?: boolean
  proxy?: boolean
  /** Round-trip of the exit probe that produced these signals. */
  latencyMs?: number
  /** Server Date header epoch ms from the proxied exit probe response. */
  serverTimeMs?: number
}

const CLOUD_ORG_PATTERN =
  /amazon|aws|google|gcp|microsoft|azure|oracle|alibaba|aliyun|tencent|digitalocean|linode|vultr|hetzner|ovh|cloudflare|m247|leaseweb|contabo|choopa|datacamp|packet|scaleway/i
const RESIDENTIAL_PATTERN =
  /comcast|verizon|at&t|spectrum|charter|bt group|deutsche telekom|ntt|kddi|softbank|virgin media|rogers|telstra/i

export function classifyExitKind(signals: EgressSignals): NetworkExitKind {
  const org = `${signals.carrierName ?? ''} ${signals.org ?? ''} ${signals.isp ?? ''}`.trim()
  if (RESIDENTIAL_PATTERN.test(org)) {
    return 'native-residential'
  }
  if (CLOUD_ORG_PATTERN.test(org)) {
    return 'datacenter'
  }
  if (signals.networkType === 'hosting') {
    return 'datacenter'
  }
  if (typeof signals.hosting === 'boolean') {
    return signals.hosting ? 'datacenter' : 'native-residential'
  }
  if (signals.networkType === 'isp') {
    return 'native-residential'
  }
  if (signals.proxy === true) {
    return 'datacenter'
  }
  if (signals.proxy === false) {
    return /broadband|cable|fiber|cellular|telecom|mobile|communications/i.test(org)
      ? 'native-residential'
      : 'unknown'
  }
  return 'unknown'
}

export function exitKindLabel(kind: NetworkExitKind): string {
  switch (kind) {
    case 'native-residential':
      return '原生住宅'
    case 'dual-isp':
      return '双 ISP'
    case 'datacenter':
      return '机房'
    default:
      return '未知类型'
  }
}

const GRADE_SCORE: Record<NetworkEgressGrade, number> = { A: 4, B: 3, C: 2, D: 1 }

export function gradeExit(kind: NetworkExitKind, signals: EgressSignals): NetworkEgressGrade {
  if (!signals.ip || !signals.countryCode) {
    return 'D'
  }
  switch (kind) {
    case 'native-residential':
      return 'A'
    case 'dual-isp':
      return 'B'
    case 'datacenter':
      return 'C'
    default:
      return 'C'
  }
}

function resolveRegisteredCountryCode(
  signals: EgressSignals,
  countryCode: string,
  carrierDomain: string | undefined
): string | undefined {
  const explicit = normalizeTwoLetterCountry(signals.registeredCountryCode)
  if (explicit) {
    return explicit
  }
  const companyCountry = normalizeTwoLetterCountry(signals.companyCountryCode)
  const asnCountry = normalizeTwoLetterCountry(signals.asnCountryCode)
  if (companyCountry && companyCountry !== countryCode) {
    return companyCountry
  }
  if (asnCountry && asnCountry !== countryCode) {
    return asnCountry
  }
  if (companyCountry || asnCountry) {
    return companyCountry ?? asnCountry
  }
  return countryCodeFromCarrierDomain(carrierDomain)
}

export function buildNetworkEgress(signals: EgressSignals): NetworkEgress | null {
  const ip = signals.ip?.trim()
  const countryCode = normalizeTwoLetterCountry(signals.countryCode)
  if (!ip || !countryCode) {
    return null
  }
  const normalized: EgressSignals = { ...signals, ip, countryCode }
  const kind = classifyExitKind(normalized)
  const providedName = signals.countryName?.trim()
  const city = signals.city?.trim()
  const region = signals.region?.trim()
  const carrierName = signals.carrierName?.trim()
  const org = signals.org?.trim() || carrierName
  const carrierDomain = signals.carrierDomain?.trim()
  const isp = signals.isp?.trim()
  const asn = signals.asn?.trim()
  const asnOrg = signals.asnOrg?.trim()
  const routeCidr = signals.routeCidr?.trim()
  const timezone = signals.timezone?.trim()
  const hostname =
    signals.hostname === undefined
      ? undefined
      : typeof signals.hostname === 'string' && signals.hostname.trim()
        ? signals.hostname.trim()
        : null
  const abuseList = Array.isArray(signals.abuseList)
    ? signals.abuseList.map((item) => item.trim()).filter(Boolean)
    : undefined
  const asnCountry = normalizeTwoLetterCountry(signals.asnCountryCode)
  const companyCountry = normalizeTwoLetterCountry(signals.companyCountryCode)
  const registeredCountryCode = resolveRegisteredCountryCode(signals, countryCode, carrierDomain)
  const registeredCountryName = registeredCountryCode
    ? countryNameFromCode(registeredCountryCode)
    : undefined
  const isBroadcastIp = registeredCountryCode ? registeredCountryCode !== countryCode : undefined
  const broadcastRegionChanged = Boolean(
    isBroadcastIp ||
    (asnCountry && asnCountry !== countryCode) ||
    (companyCountry && companyCountry !== countryCode)
  )
  return {
    ip,
    countryCode,
    countryName:
      providedName && /[\u4e00-\u9fff]/.test(providedName)
        ? providedName
        : countryNameFromCode(countryCode),
    ipTypeLabel: exitKindLabel(kind),
    grade: gradeExit(kind, normalized),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...(typeof signals.latitude === 'number' &&
    typeof signals.longitude === 'number' &&
    Number.isFinite(signals.latitude) &&
    Number.isFinite(signals.longitude) &&
    signals.latitude >= -90 &&
    signals.latitude <= 90 &&
    signals.longitude >= -180 &&
    signals.longitude <= 180
      ? { latitude: signals.latitude, longitude: signals.longitude }
      : {}),
    ...(registeredCountryCode ? { registeredCountryCode } : {}),
    ...(registeredCountryName ? { registeredCountryName } : {}),
    ...(typeof isBroadcastIp === 'boolean' ? { isBroadcastIp } : {}),
    ...(org ? { org } : {}),
    ...(carrierName ? { carrierName } : {}),
    ...(carrierDomain ? { carrierDomain } : {}),
    ...(signals.networkType ? { networkType: signals.networkType } : {}),
    ...(isp ? { isp } : {}),
    ...(asn ? { asn } : {}),
    ...(asnOrg ? { asnOrg } : {}),
    ...(routeCidr ? { routeCidr } : {}),
    ...(hostname !== undefined ? { hostname } : {}),
    ...(timezone ? { timezone } : {}),
    ...(abuseList !== undefined ? { abuseList } : {}),
    ...(broadcastRegionChanged ? { status: 'region-changed' as const } : {}),
    ...(typeof signals.latencyMs === 'number' && Number.isFinite(signals.latencyMs)
      ? { probeLatencyMs: Math.max(0, Math.round(signals.latencyMs)) }
      : {})
  }
}

export function gradeRank(grade: NetworkEgressGrade | undefined): number {
  return grade ? GRADE_SCORE[grade] : 1
}

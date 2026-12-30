import type { NetworkEgressNetworkType } from '../../../shared/security/network-monitor-types'
import type { EgressSignals } from './network-egress-grade'
import type { EgressSourceId } from './network-egress-source-parsers'

export type SourcedEgressSignals = {
  source: EgressSourceId
  signals: EgressSignals
  latencyMs?: number
}

const IP_AUTHORITY_ORDER: readonly EgressSourceId[] = [
  'ipinfo',
  'ipguide',
  'ipwhois',
  'ipquery',
  'ipapi_com',
  'ipsb',
  'ipapi_co'
]
const LOCATION_AUTHORITY_ORDER: readonly EgressSourceId[] = [
  'ipinfo',
  'ipguide',
  'ipwhois',
  'ipsb',
  'ipapi_co',
  'ipapi_com',
  'ipquery'
]
const ROUTE_AUTHORITY_ORDER: readonly EgressSourceId[] = [
  'ipguide',
  'ipinfo',
  'ipwhois',
  'ipquery',
  'ipapi_com',
  'ipsb',
  'ipapi_co'
]
const ASN_AUTHORITY_ORDER: readonly EgressSourceId[] = [
  'ipguide',
  'ipinfo',
  'ipwhois',
  'ipsb',
  'ipapi_com',
  'ipquery',
  'ipapi_co'
]
const CARRIER_DOMAIN_ORDER: readonly EgressSourceId[] = [
  'ipwhois',
  'ipguide',
  'ipinfo',
  'ipapi_com',
  'ipquery',
  'ipsb',
  'ipapi_co'
]
const CARRIER_NAME_ORDER: readonly EgressSourceId[] = [
  'ipwhois',
  'ipapi_com',
  'ipguide',
  'ipinfo',
  'ipsb',
  'ipquery',
  'ipapi_co'
]
const ISP_AUTHORITY_ORDER: readonly EgressSourceId[] = [
  'ipwhois',
  'ipapi_com',
  'ipquery',
  'ipsb',
  'ipguide',
  'ipinfo',
  'ipapi_co'
]
const HOSTNAME_AUTHORITY_ORDER: readonly EgressSourceId[] = [
  'ipapi_com',
  'ipinfo',
  'ipwhois',
  'ipguide',
  'ipquery',
  'ipsb',
  'ipapi_co'
]
const REGISTRY_SOURCE_ORDER: readonly EgressSourceId[] = ['ipapi_com', 'ipquery']

function normalizeIp(ip: string | undefined): string | undefined {
  const trimmed = ip?.trim().toLowerCase()
  return trimmed || undefined
}

function selectCanonicalIp(entries: readonly SourcedEgressSignals[]): string | undefined {
  const counts = new Map<string, number>()
  const rawByNormalized = new Map<string, string>()
  for (const entry of entries) {
    const norm = normalizeIp(entry.signals.ip)
    if (!norm) {
      continue
    }
    counts.set(norm, (counts.get(norm) ?? 0) + 1)
    if (!rawByNormalized.has(norm)) {
      rawByNormalized.set(norm, entry.signals.ip!.trim())
    }
  }
  if (counts.size === 0) {
    return undefined
  }
  let bestNorm: string | undefined
  let bestCount = -1
  let bestRank = Number.MAX_SAFE_INTEGER
  for (const [norm, count] of counts.entries()) {
    let minRank = Number.MAX_SAFE_INTEGER
    for (const entry of entries) {
      if (normalizeIp(entry.signals.ip) === norm) {
        const idx = IP_AUTHORITY_ORDER.indexOf(entry.source)
        if (idx !== -1 && idx < minRank) {
          minRank = idx
        }
      }
    }
    if (count > bestCount || (count === bestCount && minRank < bestRank)) {
      bestNorm = norm
      bestCount = count
      bestRank = minRank
    }
  }
  return bestNorm ? rawByNormalized.get(bestNorm) : undefined
}

function pickByOrder<T>(
  entries: readonly SourcedEgressSignals[],
  order: readonly EgressSourceId[],
  getter: (signals: EgressSignals) => T | undefined | null
): { value: T; entry: SourcedEgressSignals } | undefined {
  for (const sourceId of order) {
    const entry = entries.find((item) => item.source === sourceId)
    if (!entry) {
      continue
    }
    const val = getter(entry.signals)
    if (val !== undefined && val !== null && val !== '') {
      return { value: val, entry }
    }
  }
  return undefined
}

function cleanCarrierText(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) {
    return undefined
  }
  const stripped = trimmed.replace(/^AS\d+\s+/i, '').trim()
  if (stripped) {
    return stripped
  }
  return /^AS\d+$/i.test(trimmed) ? undefined : trimmed
}

function resolveMultiSourceRegisteredCountry(
  entries: readonly SourcedEgressSignals[],
  actualCountryCode: string
): { registeredCountryCode?: string; asnCountryCode?: string; companyCountryCode?: string } {
  let asnCountryCode: string | undefined
  let companyCountryCode: string | undefined
  let mismatchExplicit: string | undefined
  let sameExplicit: string | undefined
  for (const sourceId of ROUTE_AUTHORITY_ORDER) {
    const s = entries.find((item) => item.source === sourceId)?.signals
    if (!s) {
      continue
    }
    if (!asnCountryCode && s.asnCountryCode) {
      asnCountryCode = s.asnCountryCode
    }
    if (!companyCountryCode && s.companyCountryCode) {
      companyCountryCode = s.companyCountryCode
    }
    for (const c of [s.registeredCountryCode, s.companyCountryCode, s.asnCountryCode]) {
      if (!c) {
        continue
      }
      if (c !== actualCountryCode && !mismatchExplicit) {
        mismatchExplicit = c
      } else if (c === actualCountryCode && !sameExplicit) {
        sameExplicit = c
      }
    }
  }
  let registryMismatch: string | undefined
  if (!mismatchExplicit) {
    for (const sourceId of REGISTRY_SOURCE_ORDER) {
      const cc = entries.find((item) => item.source === sourceId)?.signals.countryCode
      if (cc && cc !== actualCountryCode) {
        registryMismatch = cc
        break
      }
    }
  }
  const registeredCountryCode = mismatchExplicit ?? registryMismatch ?? sameExplicit
  return {
    ...(registeredCountryCode ? { registeredCountryCode } : {}),
    ...(asnCountryCode ? { asnCountryCode } : {}),
    ...(companyCountryCode ? { companyCountryCode } : {})
  }
}

export function mergeMultiSourceEgressSignals(
  rawEntries: readonly SourcedEgressSignals[]
): EgressSignals | null {
  const validEntries = rawEntries.filter(
    (item) => Boolean(item.signals.ip?.trim()) && Boolean(item.signals.countryCode?.trim())
  )
  const canonicalIp = selectCanonicalIp(validEntries)
  const canonicalNorm = normalizeIp(canonicalIp)
  if (!canonicalIp || !canonicalNorm) {
    return null
  }
  const entries = validEntries.filter((item) => normalizeIp(item.signals.ip) === canonicalNorm)
  const countryPick = pickByOrder(entries, LOCATION_AUTHORITY_ORDER, (s) => s.countryCode)
  if (!countryPick) {
    return null
  }
  const countryCode = countryPick.value
  const countryName =
    countryPick.entry.signals.countryName ??
    pickByOrder(entries, LOCATION_AUTHORITY_ORDER, (s) => s.countryName)?.value
  const city = pickByOrder(entries, LOCATION_AUTHORITY_ORDER, (s) => s.city)?.value
  const region = pickByOrder(entries, LOCATION_AUTHORITY_ORDER, (s) => s.region)?.value
  const coords = pickByOrder(entries, LOCATION_AUTHORITY_ORDER, (s) =>
    typeof s.latitude === 'number' && typeof s.longitude === 'number'
      ? { latitude: s.latitude, longitude: s.longitude }
      : undefined
  )?.value
  const timezone = pickByOrder(entries, LOCATION_AUTHORITY_ORDER, (s) => s.timezone)?.value
  const routeCidr = pickByOrder(entries, ROUTE_AUTHORITY_ORDER, (s) => s.routeCidr)?.value
  const asn = pickByOrder(entries, ASN_AUTHORITY_ORDER, (s) => s.asn)?.value
  const asnOrg = pickByOrder(entries, ASN_AUTHORITY_ORDER, (s) => cleanCarrierText(s.asnOrg))?.value
  const carrierDomain = pickByOrder(entries, CARRIER_DOMAIN_ORDER, (s) => s.carrierDomain)?.value
  const isp = pickByOrder(entries, ISP_AUTHORITY_ORDER, (s) => cleanCarrierText(s.isp))?.value
  const carrierName =
    pickByOrder(entries, CARRIER_NAME_ORDER, (s) =>
      cleanCarrierText(s.carrierName ?? s.isp ?? s.org)
    )?.value ?? asnOrg
  const org =
    carrierName ??
    pickByOrder(entries, CARRIER_NAME_ORDER, (s) => cleanCarrierText(s.org))?.value ??
    asnOrg
  const anyHostingTrue = entries.some(
    (item) => item.signals.hosting === true || item.signals.networkType === 'hosting'
  )
  const anyHostingFalse = entries.some((item) => item.signals.hosting === false)
  const hosting = anyHostingTrue ? true : anyHostingFalse ? false : undefined
  const anyProxyTrue = entries.some((item) => item.signals.proxy === true)
  const anyProxyFalse = entries.some((item) => item.signals.proxy === false)
  const proxy = anyProxyTrue ? true : anyProxyFalse ? false : undefined
  let networkType: NetworkEgressNetworkType | undefined
  if (hosting === true) {
    networkType = 'hosting'
  } else if (hosting === false && (carrierName || isp || org)) {
    networkType = 'isp'
  } else {
    networkType = pickByOrder(entries, ROUTE_AUTHORITY_ORDER, (s) =>
      s.networkType && s.networkType !== 'unknown' ? s.networkType : undefined
    )?.value
  }
  const abuseSet = new Set<string>()
  for (const entry of entries) {
    for (const flag of entry.signals.abuseList ?? []) {
      const cleaned = flag.trim()
      if (cleaned) {
        abuseSet.add(cleaned)
      }
    }
  }
  const hostname = pickByOrder(entries, HOSTNAME_AUTHORITY_ORDER, (s) => s.hostname)?.value ?? null
  const latencies = entries
    .map((item) => item.latencyMs ?? item.signals.latencyMs)
    .filter((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0)
  const latencyMs = latencies.length > 0 ? Math.round(Math.min(...latencies)) : undefined
  const serverTimeMs = entries.find(({ signals }) => signals.serverTimeMs !== undefined)?.signals
    .serverTimeMs
  const registry = resolveMultiSourceRegisteredCountry(entries, countryCode)

  return {
    ip: canonicalIp,
    countryCode,
    ...(countryName ? { countryName } : {}),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...(coords ? coords : {}),
    ...(timezone ? { timezone } : {}),
    ...(routeCidr ? { routeCidr } : {}),
    ...(asn ? { asn } : {}),
    ...(asnOrg ? { asnOrg } : {}),
    ...(carrierDomain ? { carrierDomain } : {}),
    ...(isp ? { isp } : {}),
    ...(carrierName ? { carrierName } : {}),
    ...(org ? { org } : {}),
    ...(networkType ? { networkType } : {}),
    ...(typeof hosting === 'boolean' ? { hosting } : {}),
    ...(typeof proxy === 'boolean' ? { proxy } : {}),
    abuseList: [...abuseSet],
    hostname,
    ...registry,
    ...(serverTimeMs !== undefined ? { serverTimeMs } : {}),
    ...(latencyMs !== undefined ? { latencyMs } : {})
  }
}

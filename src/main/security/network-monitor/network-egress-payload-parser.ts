import type { NetworkEgressNetworkType } from '../../../shared/security/network-monitor-types'
import { asCoordinatePair, parseLocCoordinates } from './network-egress-coords'
import type { EgressSignals } from './network-egress-grade'
import {
  asCountryCode,
  asNonEmptyString,
  asRecord,
  collectAbuseList,
  formatAsnValue,
  normalizeCarrierDomain,
  normalizeNetworkType,
  parseIpGuidePayload,
  parseIpQueryPayload,
  parseIpWhoIsPayload,
  stripAsnPrefix
} from './network-egress-source-parsers'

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
  const coords = asCoordinatePair(location?.latitude, location?.longitude)
  const timezone = asNonEmptyString(location?.timezone)
  const carrierName = asNonEmptyString(company?.name)
  const carrierDomain = normalizeCarrierDomain(company?.domain)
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
    ...(coords ? coords : {}),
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
  if (
    !asRecord(payload) ||
    payload.status === 'fail' ||
    payload.success === false ||
    payload.error === true ||
    typeof payload.error === 'string' ||
    asRecord(payload.error)
  ) {
    return null
  }
  if (asRecord(payload.network)) {
    return parseIpGuidePayload(payload)
  }
  if (asRecord(payload.connection)) {
    return parseIpWhoIsPayload(payload)
  }
  if (asRecord(payload.risk) || asRecord(payload.isp)) {
    return parseIpQueryPayload(payload)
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
  const rawOrg =
    asNonEmptyString(payload.org) ??
    asNonEmptyString(payload.organization) ??
    asNonEmptyString(payload.company)
  const rawAs = asNonEmptyString(payload.as) ?? asNonEmptyString(payload.asn)
  const asnMatch = /^(AS\d+)\b(?:\s+(.+))?$/i.exec(rawAs ?? rawOrg ?? '')
  const asn = formatAsnValue(payload.asn) ?? (asnMatch ? asnMatch[1]!.toUpperCase() : undefined)
  // Strip leading "AS12345 " from ipinfo-style org strings when present.
  const org = stripAsnPrefix(rawOrg)
  const asnOrg =
    asnMatch?.[2]?.trim() || stripAsnPrefix(asNonEmptyString(payload.asn_organization)) || org
  const city = asNonEmptyString(payload.city)
  const region = asNonEmptyString(payload.regionName) ?? asNonEmptyString(payload.region)
  const coords =
    asCoordinatePair(payload.latitude, payload.longitude) ??
    asCoordinatePair(payload.lat, payload.lon) ??
    parseLocCoordinates(payload.loc)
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
    ...(coords ? coords : {}),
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

/** Muyu main bundle 的四家 geo 服务解析器（Rmn / Vmn / Bmn / zmn）与冲突归一（Hmn）。 */
import {
  classifyProxyIpHostingKind,
  normalizeExtendedCountryCode,
  parseAsnNumber
} from '../../../shared/muyu/environment-check/ai-restricted-regions'
import type { MuyuProxyIp } from '../../../shared/muyu/environment-check/environment-check-types'
import { normalizeCountryCode } from '../../../shared/muyu/environment-check/mainland-china-signals'
import { languagesFor, type MuyuTraceResult } from './ip-geo-shared'
import {
  asCoordinates,
  asNumber,
  asRecord,
  asString,
  parseUtcOffset,
  utcOffsetMinutesForTimezone
} from './time-utils'

export function fromIpWhoIs(
  raw: Record<string, unknown>,
  trace: MuyuTraceResult | null
): MuyuProxyIp | null {
  if (raw.success === false) {
    return null
  }
  const ip = asString(raw.ip) ?? trace?.ip ?? null
  if (!ip) {
    return null
  }
  const countryCode = normalizeCountryCode(asString(raw.country_code)) ?? trace?.countryCode ?? null
  const timezone = asRecord(raw.timezone)
  const connection = asRecord(raw.connection)
  const zone = asString(timezone?.id)
  const offsetSeconds = asNumber(timezone?.offset)
  const utcOffsetMinutes =
    offsetSeconds === null
      ? (parseUtcOffset(asString(timezone?.utc)) ??
        (zone ? utcOffsetMinutesForTimezone(zone) : null))
      : Math.round(offsetSeconds / 60)
  const isp = asString(connection?.isp) ?? asString(connection?.org)
  const asn = parseAsnNumber(connection?.asn)
  return {
    ip,
    countryCode,
    countryName: asString(raw.country),
    region: asString(raw.region),
    city: asString(raw.city),
    timezone: zone,
    utcOffsetMinutes,
    languages: languagesFor(countryCode),
    isp,
    asn,
    hostingKind: classifyProxyIpHostingKind(isp, asn),
    coordinates: asCoordinates(raw.latitude, raw.longitude)
  }
}

export function fromIpInfo(
  raw: Record<string, unknown>,
  trace: MuyuTraceResult | null
): MuyuProxyIp | null {
  if (raw.bogon === true || raw.error) {
    return null
  }
  const ip = asString(raw.ip) ?? trace?.ip ?? null
  if (!ip) {
    return null
  }
  const countryCode = normalizeCountryCode(asString(raw.country)) ?? trace?.countryCode ?? null
  const timezone = asString(raw.timezone)
  const utcOffsetMinutes = timezone ? utcOffsetMinutesForTimezone(timezone) : null
  const org = asString(raw.org)
  const asnMatch = org ? /^AS(\d+)\s+(.+)$/i.exec(org) : null
  const asn = parseAsnNumber(asnMatch?.[1] ?? org)
  const isp = asString(asnMatch?.[2]) ?? org
  const loc = asString(raw.loc)?.split(',')
  const coordinates = loc && loc.length === 2 ? asCoordinates(Number(loc[0]), Number(loc[1])) : null
  return {
    ip,
    countryCode,
    countryName: null,
    region: asString(raw.region),
    city: asString(raw.city),
    timezone,
    utcOffsetMinutes,
    languages: languagesFor(countryCode),
    isp,
    asn,
    hostingKind: classifyProxyIpHostingKind(isp, asn),
    coordinates
  }
}

export function fromIpSb(
  raw: Record<string, unknown>,
  trace: MuyuTraceResult | null
): MuyuProxyIp | null {
  const ip = asString(raw.ip) ?? trace?.ip ?? null
  if (!ip) {
    return null
  }
  const countryCode = normalizeCountryCode(asString(raw.country_code)) ?? trace?.countryCode ?? null
  const timezone = asString(raw.timezone)
  const offset = asNumber(raw.offset)
  const utcOffsetMinutes =
    offset === null
      ? timezone
        ? utcOffsetMinutesForTimezone(timezone)
        : null
      : Math.round(offset / 60)
  const isp = asString(raw.isp) ?? asString(raw.organization)
  const asn = parseAsnNumber(raw.asn)
  return {
    ip,
    countryCode,
    countryName: asString(raw.country),
    region: asString(raw.region),
    city: asString(raw.city),
    timezone,
    utcOffsetMinutes,
    languages: languagesFor(countryCode),
    isp,
    asn,
    hostingKind: classifyProxyIpHostingKind(isp, asn),
    coordinates: asCoordinates(raw.latitude, raw.longitude)
  }
}

export function fromIpApiCo(
  raw: Record<string, unknown>,
  trace: MuyuTraceResult | null
): MuyuProxyIp | null {
  if (raw.error === true) {
    return null
  }
  const ip = asString(raw.ip) ?? trace?.ip ?? null
  if (!ip) {
    return null
  }
  const countryCode = normalizeCountryCode(asString(raw.country_code)) ?? trace?.countryCode ?? null
  const timezone = asString(raw.timezone)
  const utcOffsetMinutes =
    parseUtcOffset(asString(raw.utc_offset)) ??
    (timezone ? utcOffsetMinutesForTimezone(timezone) : null)
  const extraLanguages = asString(raw.languages)
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  const isp = asString(raw.org)
  const asn = parseAsnNumber(raw.asn)
  return {
    ip,
    countryCode,
    countryName: asString(raw.country_name),
    region: asString(raw.region),
    city: asString(raw.city),
    timezone,
    utcOffsetMinutes,
    languages: languagesFor(countryCode, extraLanguages),
    isp,
    asn,
    hostingKind: classifyProxyIpHostingKind(isp, asn),
    coordinates: asCoordinates(raw.latitude, raw.longitude)
  }
}

/** geo 细节与 trace 的国家冲突时，只保留 trace 能确认的部分（Muyu Hmn）。 */
export function reconcileWithTrace(
  snapshot: MuyuProxyIp,
  trace: MuyuTraceResult | null
): MuyuProxyIp {
  const traceCountry = normalizeExtendedCountryCode(trace?.countryCode)
  if (!traceCountry || normalizeExtendedCountryCode(snapshot.countryCode) === traceCountry) {
    return snapshot
  }
  return {
    ...snapshot,
    ip: trace?.ip ?? snapshot.ip,
    countryCode: traceCountry,
    countryName: null,
    region: null,
    city: null,
    timezone: null,
    utcOffsetMinutes: null,
    languages: languagesFor(traceCountry),
    coordinates: null
  }
}

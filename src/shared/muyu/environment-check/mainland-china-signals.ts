/**
 * 复刻自 Muyu `out/shared/muyu/environment-check/mainland-china-signals.js`。
 * 跨国家码 / IANA 与 Windows 时区 / locale / 经纬度的中国大陆信号判定。
 */
import type { MuyuCoordinates } from './environment-check-types'

const MAINLAND_CHINA_IANA_TIMEZONES = new Set([
  'asia/shanghai',
  'asia/beijing',
  'asia/chongqing',
  'asia/chungking',
  'asia/harbin',
  'asia/urumqi',
  'asia/kashgar',
  'prc'
])

const NON_MAINLAND_CHINA_CODES = new Set(['HK', 'HKG', 'MO', 'MAC', 'TW', 'TWN'])

export type ParsedLocaleTag = {
  language: string | null
  script: string | null
  region: string | null
}

export function parseLocaleTag(raw: string | null | undefined): ParsedLocaleTag {
  if (!raw) {
    return { language: null, script: null, region: null }
  }
  const cleaned = raw.trim().split('.')[0]!.split('@')[0]!.replace(/_/g, '-')
  if (!cleaned || cleaned.toLowerCase() === 'c' || cleaned.toLowerCase() === 'posix') {
    return { language: null, script: null, region: null }
  }
  const parts = cleaned.split('-').filter(Boolean)
  const first = parts[0] ?? ''
  const language = /^[a-zA-Z]{2,3}$/.test(first) ? first.toLowerCase() : null
  let script: string | null = null
  let region: string | null = null
  for (const part of parts.slice(1)) {
    if (!script && /^[a-zA-Z]{4}$/.test(part)) {
      script = part[0]!.toUpperCase() + part.slice(1).toLowerCase()
    } else if (!region && (/^[a-zA-Z]{2}$/.test(part) || /^\d{3}$/.test(part))) {
      region = part.toUpperCase()
    } else if (!region && part.toUpperCase() === 'CHN') {
      region = 'CN'
    }
  }
  return { language, script, region }
}

export function normalizeCountryCode(code: string | null | undefined): string | null {
  if (!code) {
    return null
  }
  const upper = code.trim().toUpperCase()
  if (upper === 'CHN') {
    return 'CN'
  }
  return /^[A-Z]{2}$/.test(upper) ? upper : null
}

export function isMainlandChinaCountry(
  countryCode: string | null | undefined,
  countryName?: string | null
): boolean {
  const upper = countryCode?.trim().toUpperCase() ?? ''
  if (NON_MAINLAND_CHINA_CODES.has(upper)) {
    return false
  }
  if (upper === 'CN' || upper === 'CHN') {
    return true
  }
  if (!upper && countryName) {
    const lower = countryName.trim().toLowerCase()
    if (
      lower.includes('hong kong') ||
      lower.includes('macau') ||
      lower.includes('macao') ||
      lower.includes('taiwan') ||
      lower.includes('republic of china')
    ) {
      return false
    }
    return (
      lower === 'china' ||
      lower === 'mainland china' ||
      lower === "people's republic of china" ||
      lower.includes('中国大陆') ||
      lower === '中国'
    )
  }
  return false
}

export function isMainlandChinaTimezone(
  timezone: string | null | undefined,
  rawTimezoneName?: string | null
): boolean {
  for (const candidate of [timezone, rawTimezoneName]) {
    if (!candidate) {
      continue
    }
    const lower = candidate.trim().toLowerCase()
    if (MAINLAND_CHINA_IANA_TIMEZONES.has(lower) || lower === 'china standard time') {
      return true
    }
  }
  return false
}

export function isMainlandChinaLocaleTag(tag: string | null | undefined): boolean {
  if (!tag) {
    return false
  }
  return parseLocaleTag(tag).region === 'CN'
}

/** 保守的大陆坐标判定：排除港澳台与周边国家，覆盖大陆城市/省份（含海南）。 */
export function isMainlandChinaCoordinates({
  latitude: lat,
  longitude: lon
}: MuyuCoordinates): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return false
  }
  if (lat >= 22.13 && lat <= 22.515 && lon >= 113.82 && lon <= 114.45) {
    return false
  }
  if (lat > 22.515 && lat <= 22.56 && lon >= 114.12 && lon <= 114.32) {
    return false
  }
  if (lat >= 22.1 && lat <= 22.22 && lon >= 113.52 && lon <= 113.61) {
    return false
  }
  if (lat >= 21.75 && lat <= 26.45 && lon >= 119.3 && lon <= 122.25) {
    return false
  }
  if (lat >= 24.38 && lat <= 24.53 && lon >= 118.2 && lon <= 118.48) {
    return false
  }
  const eastCentralSouth = lat >= 21.5 && lat <= 41 && lon >= 106.5 && lon <= 122.9
  const hainanAndLeizhou = lat >= 18.15 && lat < 21.5 && lon >= 108.6 && lon <= 111.1
  const southwest = lat >= 24.5 && lat <= 35 && lon >= 98.5 && lon < 106.5
  const yunnanInterior = lat >= 23 && lat < 24.5 && lon >= 100.5 && lon <= 105
  const northeast = lat > 41 && lat <= 50 && lon >= 120 && lon <= 131
  const northwest = lat >= 35 && lat <= 46.5 && lon >= 80 && lon < 106.5
  const tibet = lat >= 28.5 && lat < 35 && lon >= 82 && lon < 98.5
  return (
    eastCentralSouth ||
    hainanAndLeizhou ||
    southwest ||
    yunnanInterior ||
    northeast ||
    northwest ||
    tibet
  )
}

export function greatCircleDistanceKm(a: MuyuCoordinates, b: MuyuCoordinates): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180
  const dLat = toRad(b.latitude - a.latitude)
  const dLon = toRad(b.longitude - a.longitude)
  const lat1 = toRad(a.latitude)
  const lat2 = toRad(b.latitude)
  const sinHalfLat = Math.sin(dLat / 2)
  const sinHalfLon = Math.sin(dLon / 2)
  const h = sinHalfLat * sinHalfLat + Math.cos(lat1) * Math.cos(lat2) * sinHalfLon * sinHalfLon
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** 复刻 Muyu main bundle 的 CL / Lmn：IANA 时区与 "+08:00" 偏移换算成分钟。 */
import type { MuyuCoordinates } from '../../../shared/muyu/environment-check/environment-check-types'

export function utcOffsetMinutesForTimezone(
  timezone: string,
  at: Date = new Date()
): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'shortOffset'
    }).formatToParts(at)
    const name = parts.find((part) => part.type === 'timeZoneName')?.value ?? ''
    if (name === 'GMT' || name === 'UTC') {
      return 0
    }
    const match = /^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(name)
    if (!match) {
      return null
    }
    const sign = match[1] === '-' ? -1 : 1
    const hours = Number(match[2])
    const minutes = Number(match[3] ?? '0')
    return sign * (hours * 60 + minutes)
  } catch {
    return null
  }
}

export function parseUtcOffset(raw: string | null): number | null {
  if (!raw) {
    return null
  }
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(raw.trim())
  return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : null
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function asCoordinates(lat: unknown, lon: unknown): MuyuCoordinates | null {
  const latitude = asNumber(lat)
  const longitude = asNumber(lon)
  if (
    latitude === null ||
    longitude === null ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null
  }
  return { latitude, longitude }
}

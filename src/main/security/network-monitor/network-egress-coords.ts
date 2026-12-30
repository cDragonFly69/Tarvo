export function asCoordinatePair(
  rawLat: unknown,
  rawLon: unknown
): { latitude: number; longitude: number } | undefined {
  const lat =
    typeof rawLat === 'number' ? rawLat : typeof rawLat === 'string' ? Number(rawLat) : Number.NaN
  const lon =
    typeof rawLon === 'number' ? rawLon : typeof rawLon === 'string' ? Number(rawLon) : Number.NaN
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return undefined
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return undefined
  }
  // Treat (0, 0) Null Island as missing coordinates from unpopulated GeoIP records.
  if (lat === 0 && lon === 0) {
    return undefined
  }
  return { latitude: lat, longitude: lon }
}

export function parseLocCoordinates(
  loc: unknown
): { latitude: number; longitude: number } | undefined {
  if (typeof loc !== 'string') {
    return undefined
  }
  const raw = loc.trim()
  if (!raw) {
    return undefined
  }
  const parts = raw.split(',')
  if (parts.length !== 2) {
    return undefined
  }
  return asCoordinatePair(parts[0]?.trim(), parts[1]?.trim())
}

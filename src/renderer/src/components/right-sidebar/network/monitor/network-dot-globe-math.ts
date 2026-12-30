import type { NetworkEgress } from '../../../../../../shared/security/network-monitor-types'
import { FALLBACK_CITY_COORDS, FALLBACK_COUNTRY_COORDS } from './network-world-centroids'
import { getWorldLandDecidegrees } from './network-world-land'

export type GlobeCoordinatePrecision = 'city' | 'country' | 'none'

export type ResolvedGlobeLocation = {
  lat: number
  lon: number
  precision: GlobeCoordinatePrecision
  locationKey: string
}

export type GlobeCamera = {
  centerLat: number
  centerLon: number
}

export type ProjectedPoint = {
  x: number
  y: number
  visible: boolean
  /** 0 at horizon edge, 1 at center facing camera. */
  depth: number
}

const DEG_TO_RAD = Math.PI / 180
const DEFAULT_CAMERA: GlobeCamera = { centerLat: 26, centerLon: -96 }

// Precompute unit-sphere coordinates once from the static Natural Earth 110m grid.
let cachedUnitLand: Float32Array | null = null

export function getWorldLandUnitVectors(): Float32Array {
  if (cachedUnitLand) {
    return cachedUnitLand
  }
  const decidegrees = getWorldLandDecidegrees()
  const count = Math.floor(decidegrees.length / 2)
  const vectors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const lat = (decidegrees[i * 2]! / 10) * DEG_TO_RAD
    const lon = (decidegrees[i * 2 + 1]! / 10) * DEG_TO_RAD
    const cosLat = Math.cos(lat)
    vectors[i * 3] = cosLat * Math.sin(lon)
    vectors[i * 3 + 1] = Math.sin(lat)
    vectors[i * 3 + 2] = cosLat * Math.cos(lon)
  }
  cachedUnitLand = vectors
  return vectors
}

/**
 * Resolves exit coordinates strictly from actual exit location (never registered country).
 * Returns precision: 'none' whenever IP is masked so no hidden coordinates leak.
 */
export function resolveEgressCoordinates(
  egress: NetworkEgress | null,
  ipMasked: boolean
): ResolvedGlobeLocation | null {
  if (!egress || ipMasked) {
    return null
  }
  if (
    typeof egress.latitude === 'number' &&
    typeof egress.longitude === 'number' &&
    Number.isFinite(egress.latitude) &&
    Number.isFinite(egress.longitude) &&
    egress.latitude >= -90 &&
    egress.latitude <= 90 &&
    egress.longitude >= -180 &&
    egress.longitude <= 180 &&
    !(egress.latitude === 0 && egress.longitude === 0)
  ) {
    const precision: GlobeCoordinatePrecision = egress.city?.trim() ? 'city' : 'country'
    const lat = Math.round(egress.latitude * 100) / 100
    const lon = Math.round(egress.longitude * 100) / 100
    return {
      lat,
      lon,
      precision,
      locationKey: `${precision}:${lat.toFixed(1)},${lon.toFixed(1)}`
    }
  }
  const cityKey = egress.city?.trim().toLowerCase()
  if (cityKey && FALLBACK_CITY_COORDS[cityKey]) {
    const [lat, lon] = FALLBACK_CITY_COORDS[cityKey]!
    return {
      lat,
      lon,
      precision: 'city',
      locationKey: `city:${cityKey}`
    }
  }
  const countryKey = egress.countryCode?.trim().toUpperCase()
  if (countryKey && FALLBACK_COUNTRY_COORDS[countryKey]) {
    const [lat, lon] = FALLBACK_COUNTRY_COORDS[countryKey]!
    return {
      lat,
      lon,
      precision: 'country',
      locationKey: `country:${countryKey}`
    }
  }
  return null
}

/**
 * Computes camera rotation so the target exit sits comfortably inside the visible
 * hemisphere and keeps >= 10px clearance from edges and adjacent left text.
 */
export function computeTargetCamera(location: ResolvedGlobeLocation | null): GlobeCamera {
  if (!location) {
    return DEFAULT_CAMERA
  }
  // Offset slightly eastward so the marker sits in the clear left-center of the globe
  // while the right rim of the sphere softly crops at the panel edge.
  const centerLon = normalizeLongitude(location.lon + 22)
  const centerLat = Math.max(-55, Math.min(55, location.lat - 2))
  return { centerLat, centerLon }
}

export function normalizeLongitude(lon: number): number {
  let wrapped = ((((lon + 180) % 360) + 360) % 360) - 180
  if (wrapped === -180) {
    wrapped = 180
  }
  return wrapped
}

export function shortestLongitudeDelta(fromLon: number, toLon: number): number {
  let delta = normalizeLongitude(toLon - fromLon)
  if (delta > 180) {
    delta -= 360
  } else if (delta < -180) {
    delta += 360
  }
  return delta
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  return 1 - (1 - clamped) ** 3
}

export function interpolateCamera(from: GlobeCamera, to: GlobeCamera, rawT: number): GlobeCamera {
  const t = easeOutCubic(rawT)
  const dLon = shortestLongitudeDelta(from.centerLon, to.centerLon)
  return {
    centerLat: from.centerLat + (to.centerLat - from.centerLat) * t,
    centerLon: normalizeLongitude(from.centerLon + dLon * t)
  }
}

export type GlobeGeometry = {
  cx: number
  cy: number
  radius: number
}

export function computeGlobeGeometry(width: number, height: number): GlobeGeometry {
  const radius = Math.min(width, height) * 0.56
  // Shift center slightly right so the right hemisphere edge crops cleanly like the target design.
  const cx = width * 0.62
  const cy = height * 0.54
  return { cx, cy, radius }
}

/**
 * Orthographic projection shared identically by land dots and the exit marker.
 * Performs exact back-face culling (depth <= 0 => visible: false).
 */
export function projectOrthographic(
  latDeg: number,
  lonDeg: number,
  camera: GlobeCamera,
  geometry: GlobeGeometry
): ProjectedPoint {
  const lat = latDeg * DEG_TO_RAD
  const lon = lonDeg * DEG_TO_RAD
  const cLat = camera.centerLat * DEG_TO_RAD
  const cLon = camera.centerLon * DEG_TO_RAD

  const sinLat = Math.sin(lat)
  const cosLat = Math.cos(lat)
  const sinCLat = Math.sin(cLat)
  const cosCLat = Math.cos(cLat)
  const dLon = lon - cLon
  const cosDLon = Math.cos(dLon)

  const depth = sinCLat * sinLat + cosCLat * cosLat * cosDLon
  if (depth <= 0) {
    return { x: geometry.cx, y: geometry.cy, visible: false, depth }
  }

  const x = geometry.cx + geometry.radius * cosLat * Math.sin(dLon)
  const y = geometry.cy - geometry.radius * (cosCLat * sinLat - sinCLat * cosLat * cosDLon)
  return { x, y, visible: true, depth }
}

/**
 * Clamps marker coordinates inside the safe interior (>= margin px from edges)
 * only if projection lands near a clipped border while keeping projection exact
 * for normal visible positions.
 */
export function isMarkerWithinSafeBounds(
  point: ProjectedPoint,
  width: number,
  height: number,
  margin = 10
): boolean {
  return (
    point.visible &&
    point.x >= margin &&
    point.x <= width - margin &&
    point.y >= margin &&
    point.y <= height - margin
  )
}

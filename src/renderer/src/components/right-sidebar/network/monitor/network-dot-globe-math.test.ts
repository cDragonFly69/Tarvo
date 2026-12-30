import { describe, expect, it } from 'vitest'
import type { NetworkEgress } from '../../../../../../shared/security/network-monitor-types'
import {
  computeGlobeGeometry,
  computeTargetCamera,
  getWorldLandUnitVectors,
  interpolateCamera,
  isMarkerWithinSafeBounds,
  projectOrthographic,
  resolveEgressCoordinates,
  shortestLongitudeDelta
} from './network-dot-globe-math'

const BASE_EGRESS: NetworkEgress = {
  ip: '198.51.100.42',
  countryName: '美国',
  countryCode: 'US',
  city: 'Los Angeles',
  region: 'California',
  latitude: 34.05,
  longitude: -118.24,
  ipTypeLabel: '原生住宅',
  grade: 'A',
  status: 'normal'
}

describe('network-dot-globe-math', () => {
  it('precomputes a non-empty Natural Earth 110m unit-sphere land vector buffer and caches it', () => {
    const first = getWorldLandUnitVectors()
    const second = getWorldLandUnitVectors()
    expect(first).toBe(second)
    expect(first.length).toBeGreaterThan(1500)
    expect(first.length % 3).toBe(0)
  })

  it('hides coordinates completely when IP is masked (privacy invariant)', () => {
    expect(resolveEgressCoordinates(BASE_EGRESS, true)).toBeNull()
    const live = resolveEgressCoordinates(BASE_EGRESS, false)
    expect(live).not.toBeNull()
    expect(live?.precision).toBe('city')
    expect(live?.lat).toBeCloseTo(34.05, 2)
    expect(live?.lon).toBeCloseTo(-118.24, 2)
  })

  it('distinguishes country-only precision and ignores Null Island (0, 0)', () => {
    const countryOnly = resolveEgressCoordinates(
      { ...BASE_EGRESS, city: undefined, latitude: 0, longitude: 0, countryCode: 'JP' },
      false
    )
    expect(countryOnly?.precision).toBe('country')
    expect(countryOnly?.locationKey).toBe('country:JP')
  })

  it('projects target exit onto the visible hemisphere within safe margins and culls antipode', () => {
    const loc = resolveEgressCoordinates(BASE_EGRESS, false)!
    const camera = computeTargetCamera(loc)
    const geom = computeGlobeGeometry(120, 108)
    const projected = projectOrthographic(loc.lat, loc.lon, camera, geom)
    expect(projected.visible).toBe(true)
    expect(projected.depth).toBeGreaterThan(0.5)
    expect(isMarkerWithinSafeBounds(projected, 120, 108, 10)).toBe(true)

    // Antipode on the opposite side of Earth must be back-face culled.
    const antipode = projectOrthographic(-loc.lat, loc.lon + 180, camera, geom)
    expect(antipode.visible).toBe(false)
  })

  it('interpolates camera rotation along the shortest longitude path across the antimeridian', () => {
    // Tokyo (139.65) -> Los Angeles (-118.24): shortest delta is +102.11 deg eastward across Pacific,
    // NOT -257.89 deg westward across Eurasia/Atlantic.
    const delta = shortestLongitudeDelta(139.65, -118.24)
    expect(Math.abs(delta)).toBeLessThan(110)
    expect(delta).toBeGreaterThan(95)

    const mid = interpolateCamera(
      { centerLat: 35, centerLon: 160 },
      { centerLat: 34, centerLon: -150 },
      0.5
    )
    // Midpoint across the 180° meridian should be near ±180°, never near 0° Prime Meridian.
    expect(Math.abs(mid.centerLon)).toBeGreaterThan(150)
  })
})

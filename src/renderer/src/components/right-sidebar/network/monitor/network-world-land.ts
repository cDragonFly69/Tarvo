/**
 * Simplified real-world land outlines derived from Natural Earth 1:110m Land
 * (Public Domain / CC0 — https://www.naturalearthdata.com/).
 *
 * Stored as interleaved [lon, lat, ...] rings and sampled ONCE on first globe
 * mount onto an approximately uniform spherical lattice (3.2 deg lat step,
 * 3.2 / cos(lat) deg lon step) so runtime rendering performs zero per-frame
 * geo parsing.
 */
const NATURAL_EARTH_110M_FLAT_RINGS: readonly (readonly number[])[] = [
  // North America & Central America
  [
    -168, 66, -162, 70, -150, 70, -136, 69, -124, 70, -110, 69, -95, 68, -82, 63, -78, 53, -66, 60,
    -56, 52, -60, 46, -67, 45, -70, 42, -75, 38, -81, 31, -80, 25, -82, 25, -83, 29, -90, 29, -97,
    26, -97, 20, -90, 21, -87, 21, -88, 16, -83, 15, -83, 10, -78, 8, -80, 7, -85, 10, -92, 14,
    -105, 19, -110, 24, -114, 31, -117, 32, -121, 35, -124, 40, -124, 48, -130, 54, -138, 59, -148,
    61, -154, 58, -162, 55, -166, 60, -168, 66
  ],
  // Greenland
  [-52, 60, -43, 60, -34, 66, -22, 70, -18, 77, -25, 82, -45, 83, -65, 78, -56, 70, -52, 60],
  // Baffin & Canadian Arctic
  [-80, 64, -66, 62, -62, 67, -70, 72, -82, 73, -88, 69, -80, 64],
  // Greater Antilles
  [-85, 22, -79, 23, -74, 20, -78, 20, -84, 21, -85, 22],
  // South America
  [
    -78, 9, -72, 12, -62, 10, -52, 5, -48, 0, -35, -6, -38, -14, -41, -22, -48, -26, -53, -34, -58,
    -38, -65, -42, -68, -52, -72, -54, -75, -46, -73, -36, -71, -20, -77, -12, -81, -5, -79, 2, -78,
    9
  ],
  // Continental Europe
  [
    -9, 37, -9, 43, -2, 43, -4, 48, 2, 51, 8, 54, 10, 57, 14, 54, 20, 55, 24, 57, 28, 60, 30, 60,
    32, 47, 29, 41, 24, 38, 20, 39, 16, 40, 13, 42, 9, 44, 5, 43, 0, 39, -5, 36, -9, 37
  ],
  // Scandinavia
  [5, 59, 5, 62, 11, 66, 18, 70, 28, 71, 32, 69, 28, 64, 21, 60, 16, 56, 11, 58, 5, 59],
  // Great Britain & Ireland
  [-6, 50, 1, 51, 1, 54, -2, 58, -6, 58, -5, 54, -6, 50],
  [-10, 52, -6, 52, -6, 55, -10, 54, -10, 52],
  // Iceland
  [-24, 64, -14, 64, -14, 66, -24, 66, -24, 64],
  // Africa
  [
    -17, 15, -13, 28, -6, 36, 10, 37, 12, 33, 25, 32, 32, 31, 39, 21, 43, 12, 51, 12, 49, 5, 41, -2,
    40, -12, 35, -24, 28, -33, 18, -34, 15, -26, 12, -16, 12, -6, 9, 4, 2, 6, -8, 5, -16, 11, -17,
    15
  ],
  // Madagascar
  [44, -25, 47, -25, 50, -13, 47, -13, 44, -20, 44, -25],
  // Eurasia / Asia
  [
    28, 60, 32, 69, 42, 68, 60, 70, 72, 72, 90, 74, 110, 73, 130, 72, 150, 70, 170, 66, 176, 62,
    162, 56, 156, 51, 142, 54, 136, 44, 130, 40, 126, 35, 129, 35, 122, 38, 120, 34, 122, 30, 118,
    24, 110, 20, 108, 16, 109, 11, 104, 10, 101, 13, 103, 1, 100, 5, 98, 16, 90, 22, 85, 20, 80, 10,
    77, 8, 72, 20, 67, 25, 60, 25, 56, 27, 48, 30, 52, 24, 60, 22, 54, 16, 44, 13, 39, 21, 35, 30,
    36, 37, 27, 37, 27, 41, 35, 42, 41, 42, 40, 46, 32, 47, 28, 60
  ],
  // Japan, Taiwan, Philippines, Indonesia, Sri Lanka, Australia, New Zealand
  [130, 31, 136, 34, 141, 36, 142, 41, 145, 44, 141, 45, 139, 40, 135, 36, 130, 33, 130, 31],
  [120, 22, 122, 22, 122, 25, 120, 25, 120, 22],
  [120, 14, 123, 14, 126, 8, 124, 6, 121, 10, 120, 14],
  [95, 5, 105, -6, 106, -6, 97, 4, 95, 5],
  [106, -6, 115, -8, 115, -9, 106, -7, 106, -6],
  [109, 1, 118, 5, 118, -3, 110, -3, 109, 1],
  [132, -2, 141, -2, 150, -10, 146, -10, 136, -6, 132, -2],
  [79, 6, 82, 6, 82, 10, 79, 10, 79, 6],
  [
    114, -22, 122, -18, 131, -12, 136, -12, 142, -11, 146, -19, 153, -28, 150, -37, 141, -38, 135,
    -34, 125, -34, 115, -34, 113, -26, 114, -22
  ],
  [167, -46, 172, -43, 178, -37, 174, -35, 172, -40, 166, -45, 167, -46]
]

function pointInFlatRing(lon: number, lat: number, ring: readonly number[]): boolean {
  let inside = false
  const pairs = Math.floor(ring.length / 2)
  for (let i = 0, j = pairs - 1; i < pairs; j = i++) {
    const xi = ring[i * 2]!
    const yi = ring[i * 2 + 1]!
    const xj = ring[j * 2]!
    const yj = ring[j * 2 + 1]!
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

let cachedDecidegrees: Int16Array | null = null

export function getWorldLandDecidegrees(): Int16Array {
  if (cachedDecidegrees) {
    return cachedDecidegrees
  }
  const pts: number[] = []
  const latStep = 3.2
  for (let lat = -56; lat <= 80; lat += latStep) {
    const cosLat = Math.max(0.22, Math.cos((lat * Math.PI) / 180))
    const lonStep = latStep / cosLat
    for (let lon = -180; lon < 180; lon += lonStep) {
      if (NATURAL_EARTH_110M_FLAT_RINGS.some((ring) => pointInFlatRing(lon, lat, ring))) {
        pts.push(Math.round(lat * 10), Math.round(lon * 10))
      }
    }
  }
  cachedDecidegrees = Int16Array.from(pts)
  return cachedDecidegrees
}

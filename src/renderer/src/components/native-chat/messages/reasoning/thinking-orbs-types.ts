// 1:1 types, variants, periods, and point distributions from https://www.thinkingorbs.com/r/orb.json (MIT).

export const THINKING_ORB_VARIANTS = {
  idle: ['default', 'blink'],
  working: ['default', 'gyro'],
  reasoning: ['default', 'twins'],
  searching: ['default', 'lighthouse'],
  background: ['default', 'spiral'],
  retrying: ['default', 'surge'],
  compacting: ['default', 'squeeze', 'fuse'],
  waiting: ['default'],
  using: ['default', 'tap', 'scroll', 'type', 'zoom', 'snap', 'record']
} as const

export type ThinkingOrbState = keyof typeof THINKING_ORB_VARIANTS
export type ThinkingOrbVariant<S extends ThinkingOrbState = ThinkingOrbState> =
  (typeof THINKING_ORB_VARIANTS)[S][number]

export type ThinkingOrbLookKey =
  | ThinkingOrbState
  | {
      [S in ThinkingOrbState]: `${S}-${Exclude<ThinkingOrbVariant<S>, 'default'>}`
    }[ThinkingOrbState]

export type ThinkingOrbDirection =
  | 'right'
  | 'up-right'
  | 'up'
  | 'up-left'
  | 'left'
  | 'down-left'
  | 'down'
  | 'down-right'

export type ThinkingOrbShape = {
  points: (count: number, look: string) => number[][]
  scale?: number
  tip?: number
}

export type ThinkingOrbRender = {
  mount: (orb: {
    make: (tag: string) => SVGElement
    pts: number[][]
    size: number
    radius: number
  }) => {
    dot: (i: number, x: number, y: number, r: number, a: number, dx: number, dy: number) => void
    frame?: () => void
  }
  flat?: boolean
}

export type ThinkingOrbOptions = {
  state?: ThinkingOrbState | 'base'
  variant?: string
  size?: number
  speed?: number
  label?: string
  shape?: ThinkingOrbShape | ThinkingOrbShape['points']
  render?: ThinkingOrbRender
  density?: number
  dotSize?: number
  tilt?: number
  direction?: ThinkingOrbDirection
}

export type ThinkingOrbController = {
  pause: () => void
  play: () => void
  destroy: () => void
}

export const TAU = Math.PI * 2
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

export const ease = (x: number): number => (1 - Math.cos(Math.PI * x)) / 2
export const hash = (n: number): number => {
  const s = Math.sin(n * 127.1) * 43758.5453
  return s - Math.floor(s)
}
export const dist2 = (a: number[], b: number[]): number =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

export function nearestPoints(pts: number[][], i: number, k: number): number[] {
  const idx: number[] = []
  const d: number[] = []
  const p = pts[i]
  for (let j = 0; j < pts.length; j++) {
    if (j === i) {
      continue
    }
    const e = dist2(p, pts[j])
    let at = idx.length
    if (at === k) {
      if (e >= d[k - 1]) {
        continue
      }
      at--
    }
    while (at > 0 && d[at - 1] > e) {
      idx[at] = idx[at - 1]
      d[at] = d[at - 1]
      at--
    }
    idx[at] = j
    d[at] = e
  }
  return idx
}

export const THINKING_ORB_PERIODS: Readonly<Record<ThinkingOrbLookKey, number>> = {
  idle: 6500,
  'idle-blink': 13000,
  working: 3000,
  'working-gyro': 3000,
  reasoning: 6500,
  'reasoning-twins': 6500,
  searching: 13000,
  'searching-lighthouse': 13000,
  background: 13000,
  'background-spiral': 13000,
  retrying: 13000,
  'retrying-surge': 13000,
  compacting: 10000,
  'compacting-squeeze': 10000,
  'compacting-fuse': 10000,
  waiting: 13000,
  using: 13000,
  'using-tap': 13000,
  'using-scroll': 13000,
  'using-type': 13000,
  'using-zoom': 13000,
  'using-snap': 13000,
  'using-record': 13000
}

export function isThinkingOrbState(value: string): value is ThinkingOrbState {
  return Object.hasOwn(THINKING_ORB_VARIANTS, value)
}
function isThinkingOrbLook(value: string): value is ThinkingOrbLookKey {
  return Object.hasOwn(THINKING_ORB_PERIODS, value)
}
export function resolveThinkingOrbLookKey(
  asked?: string,
  variant?: string
): { state: ThinkingOrbState; look: ThinkingOrbLookKey } {
  const named = asked === 'base' ? 'idle' : asked
  const state = named && isThinkingOrbState(named) ? named : 'idle'
  const candidate = `${state}-${variant}`
  return { state, look: isThinkingOrbLook(candidate) ? candidate : state }
}

export function computeThinkingOrbDotMetrics(
  size: number,
  state?: string,
  variant?: string,
  density = 1,
  dotSize = 1
): { look: ThinkingOrbLookKey; dens: number; count: number; radius: number; orbRadius: number } {
  const { look } = resolveThinkingOrbLookKey(state, variant)
  const dens =
    look === 'background'
      ? 1
      : look === 'using' || look === 'using-type'
        ? Math.max(4, 1000 / size)
        : 4
  const count = Math.max(8, Math.round(size * dens * density))
  const orbRadius = (size / 2) * 0.8
  const radius = (size / 64) ** 0.6 * (0.72 * Math.sqrt(4 / dens)) * dotSize
  return { look, dens, count, radius, orbRadius }
}

function spiralArms(count: number): number[][] {
  const at = (lat: number, lon: number) => [
    Math.cos(lat) * Math.cos(lon),
    Math.sin(lat),
    Math.cos(lat) * Math.sin(lon)
  ]
  const g = Math.sqrt((4 * Math.PI) / count)
  const n = 8
  const along = 0.6 * g
  return Array.from({ length: n }, (_, m) => {
    const room = m ? m & -m : n
    const lim = Math.min((85 * Math.PI) / 180, Math.acos(Math.min(1, (g * n) / (TAU * room))))
    const out: number[][] = []
    for (
      let lat = -lim + ((m * 0.618) % 1) * along;
      lat <= lim;
      lat += along / Math.sqrt(1 + Math.cos(lat) ** 2)
    ) {
      out.push(at(lat, (m / n) * TAU - lat))
    }
    return out
  }).flat()
}

export function distributeThinkingOrbPoints(
  state: ThinkingOrbLookKey,
  count: number,
  shape?: ThinkingOrbShape
): number[][] {
  if (shape) {
    return shape.points(count, state)
  }
  if (state === 'background-spiral') {
    return spiralArms(count)
  }
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - y * y)
    const th = i * GOLDEN
    return [r * Math.cos(th), y, r * Math.sin(th)]
  })
}

export const DOTS_RENDER: ThinkingOrbRender = {
  mount: ({ make, pts }) => {
    const els = pts.map(() => make('circle'))
    const hidden = new Uint8Array(pts.length)
    return {
      dot(i, x, y, r, a) {
        const el = els[i]
        const o = a.toFixed(2)
        if (o === '0.00' && hidden[i]) {
          return
        }
        hidden[i] = +(o === '0.00')
        el.setAttribute('cx', x.toFixed(2))
        el.setAttribute('cy', y.toFixed(2))
        el.setAttribute('r', Math.max(0.45, r).toFixed(2))
        el.setAttribute('fill-opacity', o)
      }
    }
  }
}

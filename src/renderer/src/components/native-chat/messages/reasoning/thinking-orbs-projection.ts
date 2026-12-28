// SVG projection and per-dot effects from Thinking Orbs (MIT).
import * as motion from './thinking-orbs-motion'
import { TAU, ease, type ThinkingOrbLookKey, type ThinkingOrbRender } from './thinking-orbs-types'
type OrbFrame = {
  state: ThinkingOrbLookKey
  pts: number[][]
  drawer: ReturnType<ThinkingOrbRender['mount']>
  flat: boolean
  reasoning: boolean
  compacting: boolean
  lit: Map<number, number>
  pan: number[] | null
  scroll: { pace: number } | null
  way: number | undefined
  t: number
  yaw: number
  period: number
  size: number
  c: number
  R: number
  rs: number
  roll: number
  sr: number
  cr: number
  sy: number
  cy: number
  st: number
  ct: number
}
export function paintOrbFrame({
  state,
  pts,
  drawer,
  flat,
  reasoning,
  compacting,
  lit,
  pan,
  scroll,
  way,
  t,
  yaw,
  period,
  size,
  c,
  R,
  rs,
  roll,
  sr,
  cr,
  sy,
  cy,
  st,
  ct
}: OrbFrame): void {
  const head = (t / 2000) * TAU + yaw
  const ahead = TAU / 2000 + TAU / period
  const headLat = (tt: number) => ((70 * Math.PI) / 180) * (1 - 2 * ((tt % 6000) / 6000))
  const glow = Math.min(1, 3 * Math.sin(Math.PI * ((t % 6000) / 6000)))
  const lens = state === 'searching' ? motion.lensAt(t) : null
  const tw =
    state === 'working-gyro'
      ? 0.5 * Math.sin((t / 2600) * TAU)
      : state === 'compacting-squeeze'
        ? Math.sin((t / 2600) * TAU)
        : 0

  let sweep: { at: number; hold: number } | null = null
  if (compacting) {
    const u = (t % 2800) / 2800
    const s = (u - 0.7) / 0.3
    const release =
      state === 'compacting-fuse'
        ? (1 - s) ** 3
        : s < 0.45
          ? 1 - 1.25 * ease(s / 0.45)
          : s < 0.7
            ? -0.25 * (1 - (s - 0.45) / 0.25) ** 2
            : 0
    sweep = { at: -1.15 + 2.3 * Math.min(1, u / 0.7), hold: u < 0.7 ? 1 : release }
  }

  let tap: ReturnType<typeof motion.tapAt> | null = state === 'using-tap' ? motion.tapAt(t) : null
  const outline = state === 'using'
  if (outline) {
    const p = way === undefined ? motion.tapAt(t) : null
    tap = p
      ? { ...p, at: motion.tipOf(p.at), click: motion.tipOf(p.click) }
      : motion.aimAt(t, ((way ?? 0) * Math.PI) / 180)
  }
  const arrowScale = outline && tap ? 1 - 0.15 * motion.pressOf(tap.since) : 1
  const type = state === 'using-type' ? motion.typeAt(t) : null
  const zoom = state === 'using-zoom' ? motion.zoomAt(t) : null
  const flash = state === 'using-snap' ? motion.snapAt(t) : null
  const lids = state === 'idle-blink' ? motion.blinkAt(t) : null
  const rec = state === 'using-record' ? motion.recAt(t) : null

  pts.forEach(([x, y, z], i) => {
    const turn = yaw + motion.TWIST * tw * y
    const [ly, lc] = tw ? [Math.sin(turn), Math.cos(turn)] : [sy, cy]
    const z1 = -x * ly + z * lc
    let vx = x * lc + z * ly
    let vy = y * ct - z1 * st
    const sx = z1
    const sy2 = vx * st
    let vz = y * st + z1 * ct
    if (pan) {
      const nx = pan[0] * vx + pan[1] * vy + pan[2] * vz
      const ny = pan[3] * vx + pan[4] * vy + pan[5] * vz
      const nz = pan[6] * vx + pan[7] * vy + pan[8] * vz
      vx = nx
      vy = ny
      vz = nz
    }
    const d = (vz + 1) / 2
    let r = (0.5 + 1.4 * d) * rs
    let a = Math.max(0, (d - 0.3) / 0.7)

    if (lens) {
      const ang = Math.acos(
        Math.min(1, (vx * lens[0] + vy * lens[1] + vz * lens[2]) / Math.hypot(vx, vy, vz))
      )
      const w = ang < motion.LENS ? (1 - (ang / motion.LENS) ** 2) ** 2 : 0
      a *= 1 - 0.55 * (1 - w)
      if (size <= 24) {
        r *= 1 + 0.5 * w
      }
      if (w) {
        vx *= 1 + 0.12 * w
        vy *= 1 + 0.12 * w
        vx += (vx - lens[0]) * 0.35 * w
        vy += (vy - lens[1]) * 0.35 * w
        r *= 1 + 0.9 * w
        a += (1 - a) * w
      }
    }
    if (sweep) {
      const q = vx
      const w = Math.min(1, Math.max(0, (sweep.at - q) / 0.2)) * sweep.hold
      const k = state === 'compacting' ? 1.5 : 1
      vx *= 1 - 0.2 * k * w
      vy *= 1 - 0.2 * k * w
      r *= 1 - 0.3 * k * w
      if (state === 'compacting-fuse') {
        a *= 1 - 0.5 * w
        const g =
          Math.exp(-(((q - sweep.at) / 0.08) ** 2)) * Math.max(0, sweep.hold) * Math.min(1, d / 0.5)
        r *= 1 + 0.8 * g
        a += (1 - a) * g
      }
    }
    if (state === 'working') {
      const u = t % 1700
      const at = 1.3 - 2.6 * ease(Math.min(1, u / 1200))
      const q = flat
        ? vy
        : vx * motion.RING_AXIS[0] + vy * motion.RING_AXIS[1] + vz * motion.RING_AXIS[2]
      const g = u < 1200 ? Math.exp(-(((q - at) / 0.2) ** 2)) : 0
      r *= 1 + 0.6 * g
      a += (1 - a) * g
      const w =
        Math.min(1, Math.max(0, (q - at) / 0.2)) *
        (u < 1200 ? 1 : 1 - Math.min(1, 1.6 * ((u - 1200) / 800)))
      vx *= 1 - 0.08 * w
      vy *= 1 - 0.08 * w
      r *= 1 - 0.15 * w
    }
    if (state === 'searching-lighthouse') {
      a *= 0.5
      const lr = Math.sin(motion.LEAN)
      const lc2 = Math.cos(motion.LEAN)
      const across = vx * lc2 - vy * lr
      const toward = -st * (vx * lr + vy * lc2) + ct * vz
      const off = Math.atan2(across, toward) - (((t / 2500) % 1) * TAU - Math.PI)
      const dphi = ((((off + Math.PI) % TAU) + TAU) % TAU) - Math.PI
      const beam = dphi < 0 ? Math.max(0, 1 + dphi / motion.TRAIL) : Math.exp(-((dphi / 0.45) ** 2))
      const g = beam * (0.25 + 0.75 * Math.min(1, Math.max(0, (d - 0.4) / 0.3)))
      r *= 1 + 0.6 * g
      a += (1 - a) * g
    }
    if (reasoning) {
      const spark = lit.get(i) ?? 0
      a *= 0.5
      if (spark) {
        r *= 1 + 0.8 * spark
        a += (1 - a) * spark
      }
    }
    if (state === 'waiting') {
      const lat = Math.asin(y / (Math.hypot(x, y, z) || 1))
      const lon = Math.atan2(z, x)
      const off = Math.atan2(Math.sin(lon - head), Math.cos(lon - head))
      const along = off * Math.cos(lat)
      const g =
        Math.exp(-(((lat - headLat(t + off / ahead)) / 0.28) ** 2)) *
        Math.exp(-((along / (off * ahead > 0 ? 0.12 : 1)) ** 2))
      const w = glow * g ** 0.6
      a = a * 0.5 + (1 - a * 0.5) * w
      r *= 1 + 1.1 * w
    }
    if (tap) {
      const n = Math.hypot(vx, vy, vz) || 1
      const off = (p: number[]) =>
        Math.acos(Math.min(1, Math.max(-1, (vx * p[0] + vy * p[1] + vz * p[2]) / n)))
      a *= outline ? 0.25 : 0.5
      const s = tap.since
      const ptr = outline ? 0 : motion.bump(off(tap.at), motion.PTR)
      const ak = off(tap.click)
      const press = motion.pressOf(s)
      const pw = press * motion.bump(ak, motion.PRESS)
      const run = Math.min(1, s / motion.RIPPLE_MS)
      const ring =
        Math.exp(-(((ak - (0.15 + 1.3 * (1 - (1 - run) ** 2))) / 0.18) ** 2)) * (1 - run) ** 2
      vx *= 1 - 0.14 * pw
      vy *= 1 - 0.14 * pw
      r *= (1 - 0.35 * pw) * (1 + 0.7 * Math.max(ring, ptr * (1 - press)))
      a += (1 - a) * Math.max(ptr, ring)
      if (
        outline &&
        motion.insidePoly(
          motion.ARROW,
          (vx - tap.at[0]) / arrowScale,
          (tap.at[1] - vy) / arrowScale
        )
      ) {
        const litAmt = Math.min(1, Math.max(0, (d - 0.5) / 0.2))
        r *= 1 + 0.15 * litAmt
        a += (1 - a) * litAmt
      }
    }
    if (type) {
      a *= 0.25
      const row = Math.round((motion.TYPE_TOP - vy) / motion.TYPE_LEAD)
      const col = Math.floor((vx - motion.TYPE_LEFT) / motion.TYPE_CELL)
      const key = motion.KEY_OF[row]?.[col]
      let g = 0
      if (
        key !== undefined &&
        key < type.n &&
        motion.TYPE_TEXT[row][col] === 'x' &&
        Math.abs(motion.TYPE_TOP - row * motion.TYPE_LEAD - vy) < 0.085
      ) {
        g = 0.75 + (key === type.n - 1 ? 0.25 * Math.exp(-type.since / 120) : 0)
      }
      const [cx, cy2] = type.caret
      if (Math.abs(vy - cy2) < 0.1) {
        g = Math.max(g, type.blink * Math.exp(-(((vx - cx) / 0.04) ** 2)))
      }
      a += (1 - a) * g * type.fade * Math.min(1, Math.max(0, (d - 0.5) / 0.2))
    }
    if (zoom) {
      const w = zoom * Math.max(0, vz)
      vx *= 1 + 0.45 * w
      vy *= 1 + 0.45 * w
      r *= 1 + 0.8 * w
      a *= Math.min(1, Math.max(0, (1.05 - Math.hypot(vx, vy)) / 0.1))
    }
    if (scroll) {
      a *= 0.55 + 0.45 * scroll.pace
    }
    if (flash !== null) {
      a *= 0.55
      r *= 1 + 0.25 * flash
      a += (1 - a) * flash
    }
    if (lids !== null) {
      const edge = Math.exp(-(((Math.abs(vy) - lids) / 0.06) ** 2)) * (lids < 1.2 ? 1 : 0)
      a *= Math.min(1, Math.max(0, (lids - Math.abs(vy)) / 0.08))
      r *= 1 + 0.4 * edge
      a += (1 - a) * edge * Math.min(1, Math.max(0, (d - 0.4) / 0.3))
    }
    if (rec !== null) {
      vx *= 0.92 + 0.08 * rec
      vy *= 0.92 + 0.08 * rec
      a *= 0.3 + 0.7 * rec
    }
    if (roll) {
      const rx = vx * cr - vy * sr
      const ry = vx * sr + vy * cr
      vx = rx
      vy = ry
    }
    drawer.dot(i, c + vx * R, c - vy * R, r, a, sx, -sy2)
  })
  drawer.frame?.()
}

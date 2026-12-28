// 1:1 per-frame motion equations from https://www.thinkingorbs.com/r/orb.json (MIT).
import {
  TAU,
  THINKING_ORB_PERIODS,
  ease,
  hash,
  type ThinkingOrbDirection,
  type ThinkingOrbLookKey
} from './thinking-orbs-types'

const clocks = new Map<string, { t: number; last: number }>()

export function tickOrbClock(look: string, now: number, speed: number): number {
  let c = clocks.get(look)
  if (!c) {
    c = { t: 0, last: now }
    clocks.set(look, c)
  }
  if (now > c.last) {
    c.t += Math.min(now - c.last, 100) * speed
    c.last = now
  }
  return c.t
}

const spring = (x: number): number =>
  1 - Math.exp(-4.5 * x) * Math.cos(3 * Math.PI * x) - x * Math.exp(-4.5)

function rewind(t: number, w: number): number {
  const P = 3200
  const k = Math.floor(t / P)
  const u = t - k * P
  const back = 0.6 * 2100 * w
  const fwd = (2000 + 100 + 100) * w
  let a: number
  if (u < 2000) {
    a = u * w
  } else if (u < 2200) {
    const x = (u - 2000) / 200
    a = (2000 + 200 * (x - (x * x) / 2)) * w
  } else if (u < 3000) {
    a = 2100 * w - back * spring((u - 2200) / 800)
  } else {
    const x = (u - 3000) / 200
    a = 2100 * w - back + 100 * x * x * w
  }
  return k * (fwd - back) + a
}

const BEAT = 2600
const SPIN = 2100

export function yawOf(state: ThinkingOrbLookKey, t: number): number {
  if (state === 'retrying') {
    return rewind(2 * t, TAU / 9000)
  }
  if (state === 'retrying-surge') {
    const turns = t / 3250
    const u = turns - Math.floor(turns)
    return (Math.floor(turns) + (1 - (1 - u) ** 3)) * TAU
  }
  if (state === 'using-scroll') {
    return 0.4
  }
  if (state === 'using-snap') {
    return (
      ((Math.floor(t / BEAT) * SPIN + Math.min(t % BEAT, SPIN)) / THINKING_ORB_PERIODS[state]) * TAU
    )
  }
  return (t / THINKING_ORB_PERIODS[state]) * TAU
}

export const RING_AXIS = (() => {
  const tip = (30 * Math.PI) / 180
  const roll = (10 * Math.PI) / 180
  return [-Math.sin(roll) * Math.cos(tip), Math.cos(roll) * Math.cos(tip), Math.sin(tip)]
})()

export const TWIST = 1.4
export const LEAN = (30 * Math.PI) / 180
export const TRAIL = Math.PI / 2
export const LENS = 0.6
export const PTR = 0.45
export const PRESS = 0.5
export const RIPPLE_MS = 600
export const FLICK = 1500
export const FLING = 1.1

const LENS_MS = 1800
const MOVE = 0.4

function spot(k: number): number[] {
  const phi = k * 2.45 + hash(k) * 1.5
  const theta = ((15 + 30 * hash(k + 0.5)) * Math.PI) / 180
  return [Math.sin(theta) * Math.cos(phi), Math.sin(theta) * Math.sin(phi), Math.cos(theta)]
}

export function lensAt(t: number): number[] {
  const k = Math.floor(t / LENS_MS)
  const u = t / LENS_MS - k
  const e = u < MOVE ? (1 - Math.cos((u / MOVE) * Math.PI)) / 2 : 1
  const a = spot(k)
  const b = spot(k + 1)
  const v = a.map((ai, j) => ai + (b[j] - ai) * e)
  const n = Math.hypot(v[0], v[1], v[2])
  return v.map((vi) => vi / n)
}

const mark = (k: number): number[] => spot(k + 57)

function slide(a: number[], b: number[], e: number): number[] {
  const v = a.map((ai, j) => ai + (b[j] - ai) * e)
  const n = Math.hypot(v[0], v[1], v[2])
  return v.map((vi) => vi / n)
}

export const bump = (ang: number, w: number): number => (ang < w ? (1 - (ang / w) ** 2) ** 2 : 0)

const TAP = 1400
export function tapAt(t: number): { at: number[]; click: number[]; since: number } {
  const k = Math.floor(t / TAP)
  const u = t / TAP - k
  const at = slide(mark(k), mark(k + 1), u < 0.35 ? ease(u / 0.35) : 1)
  return { at, click: mark(u < 0.5 ? k : k + 1), since: (u < 0.5 ? u + 0.5 : u - 0.5) * TAP }
}

export const pressOf = (s: number): number =>
  s < 60 ? s / 60 : Math.max(0, 1 - (s - 60) / 240) ** 2

export const ARROW = [
  [0, 0],
  [0, 16],
  [4, 12],
  [7, 18],
  [9, 17],
  [6, 11],
  [11, 11]
].map(([x, y]) => [x / 18, y / 18])

export function insidePoly(poly: number[][], x: number, y: number): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      hit = !hit
    }
  }
  return hit
}

const HOME = [-0.3, 0.5]
const onFace = (x: number, y: number): number[] => [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))]
export const tipOf = (p: number[]): number[] => onFace(HOME[0] + 0.35 * p[0], HOME[1] + 0.35 * p[1])

const AIM = 1800
export function aimAt(t: number, phi: number): { at: number[]; click: number[]; since: number } {
  const u = (t % AIM) / AIM
  const e = u < 0.3 ? ease(u / 0.3) : u < 0.6 ? 1 : u < 0.85 ? 1 - ease((u - 0.6) / 0.25) : 0
  const out = (s: number) =>
    onFace(HOME[0] + 0.3 * s * Math.cos(phi), HOME[1] + 0.3 * s * Math.sin(phi))
  return { at: out(e), click: out(1), since: (u < 0.45 ? u + 0.55 : u - 0.45) * AIM }
}

const ZOOM = 2600
export function snapAt(t: number): number {
  const u = (t % BEAT) - SPIN
  return u < 0 ? 0 : Math.exp(-u / 220)
}
export function blinkAt(t: number): number {
  const u = t % BEAT
  return u < 120
    ? 1.2 * (1 - ease(u / 120))
    : u < 180
      ? 0
      : u < 430
        ? 1.2 * ease((u - 180) / 250)
        : 1.2
}

const REC = 1200
export const recAt = (t: number): number => Math.abs(1 - 2 * ((t % REC) / REC))
export function zoomAt(t: number): number {
  const u = (t % ZOOM) / ZOOM
  return u < 0.25 ? ease(u / 0.25) : u < 0.5 ? 1 : u < 0.75 ? 1 - ease((u - 0.5) / 0.25) : 0
}

export function scrollAt(t: number): { by: number; pace: number } {
  const k = Math.floor(t / FLICK)
  const x = Math.min(1, (t / FLICK - k) / 0.75)
  return { by: (k + 1 - (1 - x) ** 3) * FLING, pace: (1 - x) ** 2 }
}

export const DIRECTIONS: Readonly<Record<ThinkingOrbDirection, number>> = {
  right: 0,
  'up-right': 45,
  up: 90,
  'up-left': 135,
  left: 180,
  'down-left': 225,
  down: 270,
  'down-right': 315
}

export const PAN = [90, 270, 45, 180, 0, 225].map((deg) => (deg * Math.PI) / 180)

export function panTurn(phi: number, th: number): number[] {
  const ax = -Math.sin(phi)
  const ay = Math.cos(phi)
  const s = Math.sin(th)
  const c = Math.cos(th)
  const v = 1 - c
  return [
    c + ax * ax * v,
    ax * ay * v,
    ay * s,
    ax * ay * v,
    c + ay * ay * v,
    -ax * s,
    -ay * s,
    ax * s,
    c
  ]
}

export const timesMat3 = (m: number[], n: number[]): number[] =>
  m.map(
    (_, i) =>
      m[i - (i % 3)] * n[i % 3] +
      m[i - (i % 3) + 1] * n[(i % 3) + 3] +
      m[i - (i % 3) + 2] * n[(i % 3) + 6]
  )

export const TYPE_TEXT = ['xxxx xxx xx', 'xxxxx xx xxxx', 'xxx xxxxx']
export const TYPE_CELL = 0.09
export const TYPE_LEAD = 0.3
export const TYPE_TOP = 0.33
export const TYPE_LEFT = -0.5

const KEYS = (() => {
  let at = 0
  return TYPE_TEXT.flatMap((line, row) =>
    [...line].map((ch, col) => {
      const key = { row, col, at }
      at += ch === ' ' ? 200 : col === line.length - 1 ? 350 : 70 + 60 * hash(row * 31 + col)
      return key
    })
  )
})()

export const KEY_OF = TYPE_TEXT.map((_, row) => KEYS.flatMap((k, i) => (k.row === row ? [i] : [])))
const TYPED = KEYS.at(-1)?.at ?? 0
const PARAGRAPH = TYPED + 1300

export function typeAt(t: number): {
  n: number
  since: number
  blink: number
  caret: [number, number]
  fade: number
} {
  const c = t % PARAGRAPH
  let n = 0
  while (n < KEYS.length && KEYS[n].at <= c) {
    n++
  }
  const since = n ? c - KEYS[n - 1].at : Infinity
  const next = KEYS[n] ?? { row: TYPE_TEXT.length - 1, col: (TYPE_TEXT.at(-1) ?? '').length }
  const blink = since < 300 ? 1 : +(Math.floor(c / 450) % 2 === 0)
  return {
    n,
    since,
    blink,
    caret: [TYPE_LEFT + next.col * TYPE_CELL, TYPE_TOP - next.row * TYPE_LEAD],
    fade: c < TYPED + 900 ? 1 : Math.max(0, 1 - (c - TYPED - 900) / 300)
  }
}

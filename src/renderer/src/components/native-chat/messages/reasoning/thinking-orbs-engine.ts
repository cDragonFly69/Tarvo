// 1:1 renderer & lifecycle from https://www.thinkingorbs.com/r/orb.json (MIT License, Yogesh Arc),
// suspending requestAnimationFrame whenever paused, offscreen, or hidden.
import { paintOrbFrame } from './thinking-orbs-projection'
import {
  DIRECTIONS,
  FLICK,
  FLING,
  PAN,
  panTurn,
  scrollAt,
  tickOrbClock,
  timesMat3,
  yawOf
} from './thinking-orbs-motion'
import {
  DOTS_RENDER,
  TAU,
  THINKING_ORB_PERIODS,
  computeThinkingOrbDotMetrics,
  dist2,
  distributeThinkingOrbPoints,
  ease,
  hash,
  nearestPoints,
  resolveThinkingOrbLookKey,
  type ThinkingOrbController,
  type ThinkingOrbOptions
} from './thinking-orbs-types'

export {
  THINKING_ORB_PERIODS,
  THINKING_ORB_VARIANTS,
  isThinkingOrbState,
  computeThinkingOrbDotMetrics,
  nearestPoints,
  resolveThinkingOrbLookKey,
  type ThinkingOrbController,
  type ThinkingOrbDirection,
  type ThinkingOrbLookKey,
  type ThinkingOrbOptions,
  type ThinkingOrbRender,
  type ThinkingOrbShape,
  type ThinkingOrbState,
  type ThinkingOrbVariant
} from './thinking-orbs-types'

const HOP = 220
const TAIL = 5
const REACH = 24
const WALK = 16

export function mountThinkingOrb(
  svg: SVGSVGElement,
  {
    state: asked,
    variant,
    size = 20,
    speed = 1,
    label,
    shape,
    render = DOTS_RENDER,
    density = 1,
    dotSize = 1,
    tilt = 20,
    direction
  }: ThinkingOrbOptions = {}
): ThinkingOrbController {
  const { look: state } = resolveThinkingOrbLookKey(asked, variant)
  const attrs = { width: size, height: size, viewBox: `0 0 ${size} ${size}`, fill: 'currentColor' }
  for (const [k, v] of Object.entries(attrs)) {
    svg.setAttribute(k, String(v))
  }
  if (label) {
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', label)
    svg.removeAttribute('aria-hidden')
  } else {
    svg.setAttribute('aria-hidden', 'true')
    svg.removeAttribute('role')
    svg.removeAttribute('aria-label')
  }

  const { count, radius: rs } = computeThinkingOrbDotMetrics(size, asked, variant, density, dotSize)
  const form = typeof shape === 'function' ? { points: shape } : shape
  const c = size / 2
  const R = c * 0.8 * (form?.scale ?? 1)
  const pts = distributeThinkingOrbPoints(state, count, form)
  const make = (tag: string) =>
    svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', tag))
  const drawer = render.mount({ make, pts, size, radius: rs })
  const flat = Boolean(render.flat)

  const reasoning = (state === 'reasoning' || state === 'reasoning-twins') && pts.length > 1
  const compacting = state === 'compacting' || state === 'compacting-fuse'
  const near = reasoning ? pts.map((_, i) => nearestPoints(pts, i, REACH)) : []
  const walks: number[][] = Array.from({ length: state === 'reasoning-twins' ? 2 : 1 }, () => [])
  let hops = 0
  let panned = { k: 0, m: [1, 0, 0, 0, 1, 0, 0, 0, 1] }

  const draw = (t: number) => {
    const period = THINKING_ORB_PERIODS[state]
    const yaw = yawOf(state, t)
    const scroll = state === 'using-scroll' ? scrollAt(t) : null
    const way = direction ? DIRECTIONS[direction] : undefined
    let pan: number[] | null = null
    if (scroll && way !== undefined) {
      pan = panTurn((way * Math.PI) / 180 + Math.PI, scroll.by)
    } else if (scroll) {
      const k = Math.floor(t / FLICK)
      if (k < panned.k) {
        panned = { k: 0, m: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
      }
      for (; panned.k < k; panned.k++) {
        panned.m = timesMat3(panTurn(PAN[panned.k % PAN.length], FLING), panned.m)
      }
      pan = timesMat3(panTurn(PAN[k % PAN.length], scroll.by - k * FLING), panned.m)
    }

    const gyro = state === 'working-gyro' ? (t / 5000) * TAU : null
    const pitch =
      (((flat ? 0 : tilt) + (form?.tip ?? 0) + (gyro === null ? 0 : 10 * Math.cos(gyro))) *
        Math.PI) /
      180
    const roll = gyro === null ? 0 : (12 * Math.sin(gyro) * Math.PI) / 180
    const sr = Math.sin(roll)
    const cr = Math.cos(roll)
    const sy = Math.sin(yaw)
    const cy = Math.cos(yaw)
    const st = Math.sin(pitch)
    const ct = Math.cos(pitch)
    const facing = (k: number) => pts[k][1] * st + (-pts[k][0] * sy + pts[k][2] * cy) * ct

    const lit = new Map<number, number>()
    if (reasoning) {
      const s = t / HOP
      const n = Math.floor(s)
      const f = s - n
      if (!walks[0].length) {
        const first = [...pts.keys()].reduce((b, k) => (facing(k) > facing(b) ? k : b), 0)
        const apart = (k: number) => facing(k) + dist2(pts[k], pts[first])
        walks.forEach((walk, w) =>
          walk.push(w ? [...pts.keys()].reduce((b, k) => (apart(k) > apart(b) ? k : b), 0) : first)
        )
      }
      hops = Math.max(hops, n - WALK)
      for (; hops < n; hops++) {
        walks.forEach((walk, w) => {
          const recent = walk.slice(-8)
          const from = walk.at(-1) ?? 0
          let best = -1
          let score = -Infinity
          const other = state === 'reasoning-twins' ? walks[1 - w].at(-1) : undefined
          near[from].forEach((k, j) => {
            const apart =
              other === undefined ? 0 : 1.2 * Math.min(Math.sqrt(dist2(pts[k], pts[other])), 0.8)
            const sc = facing(k) + 0.35 * hash(hops * 31 + j + w * 977) + apart
            if (!recent.includes(k) && sc > score) {
              score = sc
              best = k
            }
          })
          walk.push(best < 0 ? near[from][0] : best)
          if (walk.length > WALK) {
            walk.shift()
          }
        })
      }
      for (const walk of walks) {
        for (let j = TAIL - 1; j >= 0; j--) {
          const idx = walk[walk.length - 1 - j]
          if (idx !== undefined) {
            const v = j === 0 ? ease(Math.min(1, f * 2)) : 1 - (j - 1 + f) / TAIL
            lit.set(idx, Math.max(lit.get(idx) ?? 0, v))
          }
        }
      }
    }

    paintOrbFrame({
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
    })
  }

  const look = `${state}@${speed}`
  draw(tickOrbClock(look, performance.now(), speed))
  const reducedMotion =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

  let intersecting = typeof IntersectionObserver === 'undefined'
  let documentVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden'
  let externallyPaused = false
  let raf = 0
  let dead = false

  const paused = () =>
    dead || externallyPaused || reducedMotion?.matches || !intersecting || !documentVisible
  const stopLoop = () => {
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }
  const frame = (now: number) => {
    raf = 0
    if (paused()) {
      return
    }
    draw(tickOrbClock(look, now, speed))
    raf = requestAnimationFrame(frame)
  }
  const syncLoop = () => {
    if (paused()) {
      stopLoop()
      return
    }
    if (!raf) {
      raf = requestAnimationFrame(frame)
    }
  }

  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          intersecting = entries.at(-1)?.isIntersecting ?? false
          syncLoop()
        })
      : null
  io?.observe(svg)
  reducedMotion?.addEventListener('change', syncLoop)

  const handleVisibilityChange = () => {
    documentVisible = document.visibilityState !== 'hidden'
    syncLoop()
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
  syncLoop()

  return {
    pause() {
      externallyPaused = true
      stopLoop()
    },
    play() {
      externallyPaused = false
      syncLoop()
    },
    destroy() {
      dead = true
      stopLoop()
      io?.disconnect()
      reducedMotion?.removeEventListener('change', syncLoop)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      svg.replaceChildren()
    }
  }
}

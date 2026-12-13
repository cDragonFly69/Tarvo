// Drawing adapted from the user-supplied EffortSlider; provenance is recorded in docs/source-provenance.md.
type RGB = readonly [number, number, number]
const TAU = Math.PI * 2
export const EFFORT_SLIDER_THUMB_WIDTH = 24
const DOT_PITCH = 3.5
const DOT_SIZE = 1.5
const TRAIL_LENGTH = 0.75
export const FX_X = 32
export const FX_Y = 40
export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))
const easeOutCubic = (value: number) => 1 - (1 - clamp(value, 0, 1)) ** 3
const hash = (seed: number) => {
  const value = Math.sin(seed * 127.1) * 43758.5453
  return value - Math.floor(value)
}
const smoothstep = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t)
}
const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
]
const rgba = (color: RGB, alpha: number) => `rgba(${color.join(',')},${alpha})`
export type CanvasSurface = {
  context: CanvasRenderingContext2D
  width: number
  height: number
}
type Dot = {
  x: number
  y: number
  /** Random threshold: the dot shows where the trail's density exceeds it. */
  density: number
  /** Offsets the reveal so the growing front looks organic. */
  jitter: number
  /** Twinkle phase and speed. */
  phase: number
  speed: number
}

export type TrackLayout = {
  width: number
  height: number
  dots: Dot[]
}

type TrailSpark = {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  size: number
  /** How far toward the glint this spark is tinted. */
  mix: number
}

export type TrailColors = {
  dot: RGB
  accent: RGB
  glint: RGB
}

export type TrailMotion = {
  ultra: number
  growing: boolean
  burstStart: number
  sparks: TrailSpark[]
  fxDirty: boolean
}

export function readTrailColors(element: HTMLElement): TrailColors {
  const computed = getComputedStyle(element)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    throw new Error('EffortSlider requires a 2D canvas context')
  }
  const read = (token: string): RGB => {
    context.clearRect(0, 0, 1, 1)
    context.fillStyle = computed.getPropertyValue(token).trim()
    context.fillRect(0, 0, 1, 1)
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data
    return [r, g, b]
  }
  return {
    accent: read('--lumesec'),
    glint: read('--lumesec-glint'),
    dot: mixRgb(read('--muted-foreground'), read('--card'), 1 / 3)
  }
}

export function buildLattice(width: number, height: number) {
  const columns = Math.floor((width - 4) / DOT_PITCH)
  const rows = Math.floor((height - 4) / DOT_PITCH)
  const left = (width - (columns - 1) * DOT_PITCH) / 2
  const top = (height - (rows - 1) * DOT_PITCH) / 2
  const dots: Dot[] = []
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const seed = column * 31 + row * 7 + 1
      dots.push({
        x: left + column * DOT_PITCH,
        y: top + row * DOT_PITCH,
        density: hash(seed),
        jitter: hash(seed + 1.13),
        phase: hash(seed + 0.37) * TAU,
        speed: 2 + hash(seed + 0.71) * 5
      })
    }
  }
  return dots
}

/** Pixel sparks for the arrival burst: most shoot left along the trail, some spray all around. */
export function arrivalSparks(x: number, y: number): TrailSpark[] {
  return Array.from({ length: 110 }, (_, i) => {
    const alongTrail = i < 78
    const angle = alongTrail ? Math.PI + (Math.random() - 0.5) * 1.3 : Math.random() * TAU
    const speed = alongTrail ? 160 + Math.random() * 520 : 70 + Math.random() * 230
    return {
      x: x + (Math.random() - 0.5) * 6,
      y: y + (Math.random() - 0.5) * 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * (alongTrail ? 0.75 : 1),
      age: 0,
      life: 0.45 + Math.random() * 0.75,
      size: Math.random() < 0.25 ? 2.5 : 1.5,
      mix: Math.random()
    }
  })
}

/** The Ultracode trail on the track's dot lattice. Every other level leaves the track plain. */
export function drawTrail(
  context: CanvasRenderingContext2D,
  track: TrackLayout,
  colors: TrailColors,
  state: TrailMotion,
  thumbX: number,
  now: number,
  reduced: boolean
) {
  const { width, height } = track
  if (!width) {
    return
  }
  context.clearRect(0, 0, width, height)
  if (state.ultra <= 0) {
    return
  }
  const growth = state.growing ? easeOutCubic(state.ultra) : state.ultra // shoots out, then settles
  const { glint } = colors
  const t = now / 1000
  const start = thumbX // extend behind the knob so there is no hard vertical seam
  const length = width * TRAIL_LENGTH // and reaches three quarters of the track

  // soft luminous glint bloom near the knob over the vibrant gradient track
  const bloom = context.createLinearGradient(start, 0, start - length * 0.55, 0)
  bloom.addColorStop(0, rgba(glint, 0.24 * smoothstep(0, 0.35, growth)))
  bloom.addColorStop(1, rgba(glint, 0))
  context.fillStyle = bloom
  context.fillRect(Math.max(0, start - length * 0.55), 0, Math.min(length * 0.55, start), height)

  // light pulses, travelling right to left (0 = thumb, 1 = end of trail)
  const pulses = reduced ? [] : [(t * 0.48) % 1.3, (t * 0.48 + 0.62) % 1.3]
  const pulseStrength = reduced ? 0 : smoothstep(0.55, 1, growth)
  const flashWindow = state.growing && !reduced ? 1 - smoothstep(0.9, 1, growth) : 0
  const since = now - state.burstStart
  const burstGlow = state.burstStart > 0 && since < 1500 && !reduced ? Math.exp(-since / 280) : 0

  for (const d of track.dots) {
    const n = (start - d.x) / length
    if (n < 0 || n > 1) {
      continue
    }

    // procedural reveal: near dots first, with jitter so the front looks organic
    const threshold = n * 0.82 + d.jitter * 0.18
    const appear = clamp((growth - threshold) / 0.07, 0, 1)
    if (appear <= 0) {
      continue
    }

    let pulse = 0
    for (const p of pulses) {
      const distance = n - p
      pulse += Math.exp(-(distance * distance) / (2 * 0.045 * 0.045))
    }
    pulse = Math.min(1, pulse) * pulseStrength * (1 - n * 0.35)

    const density = 0.9 - 0.8 * n ** 0.85 + pulse * 0.25 + burstGlow * 0.75
    if (d.density > density) {
      continue
    }

    let alpha = 0.82 - 0.62 * n
    let white = 0.48 + (1 - n) * 0.32

    if (flashWindow > 0) {
      const flash = Math.exp(-(growth - threshold) / 0.05) * flashWindow
      alpha += flash * 0.45
      white += flash * 0.45
    }
    if (!reduced) {
      alpha *= 0.58 + 0.42 * Math.sin(t * d.speed + d.phase)
    }
    alpha += pulse * 0.55 + burstGlow * 0.65
    white += pulse * 0.4 + burstGlow * 0.4
    alpha *= appear * (1 - smoothstep(0.76, 1, n) * 0.72)

    alpha = clamp(alpha, 0, 0.92)
    if (alpha < 0.03) {
      continue
    }
    white = clamp(white, 0, 1)
    // luminous glint-to-white stardust pixels dancing over the solid vibrant gradient fill
    const red = glint[0] + (255 - glint[0]) * white
    const green = glint[1] + (255 - glint[1]) * white
    const blue = glint[2] + (255 - glint[2]) * white
    context.globalAlpha = alpha
    context.fillStyle = `rgb(${red | 0},${green | 0},${blue | 0})`
    context.fillRect(d.x - DOT_SIZE / 2, d.y - DOT_SIZE / 2, DOT_SIZE, DOT_SIZE)
  }
  context.globalAlpha = 1
}

/** The arrival shock streak and sparks, on the canvas that extends past the track. Returns whether anything is alive. */
export function drawEffects(
  surface: CanvasSurface,
  track: TrackLayout,
  colors: TrailColors,
  state: TrailMotion,
  thumbX: number,
  now: number,
  delta: number
) {
  const { context, width, height } = surface
  const since = now - state.burstStart
  const shock = state.burstStart > 0 && since < 420
  if (!state.sparks.length && !shock) {
    if (state.fxDirty) {
      context.clearRect(0, 0, width, height)
      state.fxDirty = false
    }
    return false
  }
  state.fxDirty = true
  const { accent, glint } = colors
  context.clearRect(0, 0, width, height)
  const cx = thumbX + FX_X
  const cy = track.height / 2 + FX_Y

  // shock streak: a light beam fired left along the track
  if (shock) {
    const k = since / 420
    const reach = easeOutCubic(k * 1.6) * track.width * 0.9
    const alpha = 0.55 * (1 - k)
    const beam = context.createLinearGradient(cx, 0, cx - reach, 0)
    beam.addColorStop(0, rgba(glint, alpha))
    beam.addColorStop(0.25, rgba(accent, alpha * 0.8))
    beam.addColorStop(1, rgba(accent, 0))
    context.fillStyle = beam
    const thickness = 3 + 8 * (1 - k)
    context.fillRect(cx - reach, cy - thickness / 2, reach, thickness)
  }

  const drag = Math.exp(-delta * 3.4)
  const alive: TrailSpark[] = []
  for (const spark of state.sparks) {
    spark.age += delta
    if (spark.age >= spark.life) {
      continue
    }
    spark.vx *= drag
    spark.vy *= drag
    spark.x += spark.vx * delta
    spark.y += spark.vy * delta
    const life = 1 - spark.age / spark.life
    const hot = Math.max(0, 1 - spark.age / 0.12)
    const color = mixRgb(accent, glint, Math.min(1, spark.mix * 0.6 + hot))
    context.globalAlpha = life ** 1.3
    context.fillStyle = `rgb(${color[0] | 0},${color[1] | 0},${color[2] | 0})`
    // snap to the pixel lattice feel: square sparks
    context.fillRect(
      Math.round(spark.x * 2) / 2,
      Math.round(spark.y * 2) / 2,
      spark.size,
      spark.size
    )
    alive.push(spark)
  }
  context.globalAlpha = 1
  state.sparks = alive
  return alive.length > 0 || shock
}

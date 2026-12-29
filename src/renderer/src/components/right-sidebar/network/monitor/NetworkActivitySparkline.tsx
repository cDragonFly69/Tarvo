import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  activityBucketStart,
  NETWORK_ACTIVITY_BUCKET_MS
} from '../../../../../../shared/security/network-activity-buckets'
import type { NetworkRouteMode } from '../../../../../../shared/security/network-monitor-types'
import { cn } from '@/lib/class-names'
import { activityOf } from './network-monitor-presentation'

const STEP = 8
const BASELINE = 17
const HEIGHT = 14
const PULSE = [
  [0, 0],
  [0.26, 0],
  [0.36, 0.1],
  [0.46, 1],
  [0.6, -0.32],
  [0.72, 0],
  [1, 0]
] as const
const ROUTE_COLOR: Record<NetworkRouteMode, string> = {
  proxied: 'text-status-success',
  'self-ip': 'text-status-warning',
  direct: 'text-muted-foreground',
  idle: 'text-foreground/20'
}

function tipHeight(phase: number): number {
  for (let i = 1; i < PULSE.length; i++) {
    const [end, y] = PULSE[i]
    if (phase <= end) {
      const [start, previous] = PULSE[i - 1]
      return previous + ((y - previous) * (phase - start)) / (end - start)
    }
  }
  return 0
}

type Draw = (time: number) => boolean

function createActivityClock() {
  const rows = new Map<Element, Draw>()
  const visibleRows = new Set<Element>()
  let observer: IntersectionObserver | undefined
  let frame: number | undefined
  let motion: MediaQueryList | undefined

  function tick(timestamp: number): void {
    frame = undefined
    if (!motion || motion.matches || document.visibilityState === 'hidden') {
      return
    }
    const time = performance.timeOrigin + timestamp
    for (const row of visibleRows) {
      if (!rows.get(row)?.(time)) {
        visibleRows.delete(row)
        observer?.unobserve(row)
        rows.delete(row)
      }
    }
    if (visibleRows.size) {
      frame = requestAnimationFrame(tick)
    }
  }

  function sync(): void {
    if (frame !== undefined) {
      cancelAnimationFrame(frame)
    }
    frame = undefined
    if (motion?.matches) {
      for (const draw of rows.values()) {
        draw(Infinity)
      }
    } else if (motion && visibleRows.size && document.visibilityState !== 'hidden') {
      frame = requestAnimationFrame(tick)
    }
  }

  return {
    start() {
      motion = window.matchMedia('(prefers-reduced-motion: reduce)')
      motion.addEventListener('change', sync)
      document.addEventListener('visibilitychange', sync)
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && rows.has(entry.target)) {
            visibleRows.add(entry.target)
          } else {
            visibleRows.delete(entry.target)
          }
        }
        sync()
      })
      for (const row of rows.keys()) {
        observer.observe(row)
      }
      return () => {
        observer?.disconnect()
        observer = undefined
        motion?.removeEventListener('change', sync)
        motion = undefined
        document.removeEventListener('visibilitychange', sync)
        visibleRows.clear()
        sync()
      }
    },
    update(row: Element, draw: Draw) {
      if (!rows.has(row)) {
        observer?.observe(row)
      }
      rows.set(row, draw)
      if (motion?.matches) {
        draw(Infinity)
      }
    },
    remove(row: Element) {
      observer?.unobserve(row)
      rows.delete(row)
      visibleRows.delete(row)
      if (!visibleRows.size) {
        sync()
      }
    }
  }
}

const Clock = createContext<ReturnType<typeof createActivityClock> | null>(null)
const SampleTime = createContext<number | undefined>(undefined)

export function NetworkActivityTimeline({
  children,
  visible,
  sampledAt
}: {
  children: ReactNode
  visible: boolean
  sampledAt?: number
}): React.JSX.Element {
  const [clock] = useState(createActivityClock)
  useLayoutEffect(() => (visible ? clock.start() : undefined), [clock, visible])
  return (
    <Clock.Provider value={clock}>
      <SampleTime.Provider value={sampledAt}>{children}</SampleTime.Provider>
    </Clock.Provider>
  )
}

export function NetworkActivitySparkline({
  buckets,
  routeMode,
  label
}: {
  buckets: readonly number[] | undefined
  routeMode: NetworkRouteMode
  label: string
}): React.JSX.Element {
  const clock = useContext(Clock)
  const sampledAt = useContext(SampleTime)
  const trace = useRef<SVGPolylineElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const values = activityOf(buckets)
  const width = values.length * STEP
  const points = values.flatMap((value, index) =>
    PULSE.map(([x, y]) => `${(index + x) * STEP},${BASELINE - value * HEIGHT * y}`)
  )
  // A flat continuation lets the last pulse leave the viewport even if IPC goes quiet.
  points.push(`${width * 2},${BASELINE}`)

  useLayoutEffect(() => {
    const row = trace.current?.ownerSVGElement
    if (!row || !clock) {
      return
    }
    return () => clock.remove(row)
  }, [clock])

  useLayoutEffect(() => {
    const line = trace.current
    const dot = tip.current
    if (!clock || !line?.ownerSVGElement || !dot) {
      return
    }
    const now = performance.timeOrigin + Number(document.timeline?.currentTime ?? 0)
    const start = activityBucketStart(sampledAt ?? now)
    const draw = (time: number): boolean => {
      // Reveal each bucket once it has closed, so late events cannot move a visible peak.
      const phase = time === Infinity ? 1 : (time - start) / NETWORK_ACTIVITY_BUCKET_MS - 1
      const offset = Math.max(-width, (1 - phase) * STEP)
      const height = phase < 0 ? values.at(-2) : phase < 1 ? values.at(-1) : 0
      line.style.transform = `translateX(${offset}px)`
      dot.style.transform = `translateY(${-HEIGHT * (height ?? 0) * tipHeight(Math.max(0, phase + 1) % 1)}px)`
      return offset > -width
    }
    if (routeMode === 'idle' || !values.some((value) => value > 0)) {
      clock.remove(line.ownerSVGElement)
      draw(Infinity)
      return
    }
    draw(now)
    clock.update(line.ownerSVGElement, draw)
  }, [clock, routeMode, sampledAt, values, width])

  return (
    <span
      className={cn(
        'relative block h-6 [mask-image:linear-gradient(to_right,transparent,black_0.875rem)]',
        ROUTE_COLOR[routeMode]
      )}
    >
      <span className="absolute inset-y-0 right-[3px] left-0 overflow-hidden">
        <svg
          width={width}
          height={24}
          role="img"
          aria-label={label}
          data-network-sparkline=""
          data-route-mode={routeMode}
          className="absolute right-0 overflow-visible"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline ref={trace} points={points.join(' ')} />
        </svg>
      </span>
      <span
        ref={tip}
        className={cn(
          'absolute right-px top-[15px] size-1 rounded-full bg-current',
          routeMode === 'idle' && 'invisible'
        )}
      />
    </span>
  )
}

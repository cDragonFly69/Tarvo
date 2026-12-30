import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  buildSparklineSegments,
  formatLiveRate,
  type NetworkTrafficSeriesStore
} from './network-traffic-series'

const SPARK_WIDTH = 78
const SPARK_HEIGHT = 22
const STROKE_WIDTH = 1.4
const END_DOT_RADIUS = 1.8

type RowDraw = (nowMs: number) => void

function createSparklineScheduler() {
  const rows = new Map<Element, RowDraw>()
  const visibleRows = new Set<Element>()
  let observer: IntersectionObserver | undefined
  let rafId: number | undefined
  let motion: MediaQueryList | undefined
  let lastPaint = 0

  function drawAll(nowMs: number): void {
    for (const row of visibleRows) {
      rows.get(row)?.(nowMs)
    }
  }

  function tick(timestamp: number): void {
    rafId = undefined
    if (!motion || motion.matches || document.visibilityState === 'hidden') {
      return
    }
    // ~20fps is plenty for smooth 30s horizontal scrolling without unnecessary CPU churn.
    if (timestamp - lastPaint >= 50) {
      lastPaint = timestamp
      drawAll(Date.now())
    }
    if (visibleRows.size > 0) {
      rafId = requestAnimationFrame(tick)
    }
  }

  function sync(): void {
    if (rafId !== undefined) {
      cancelAnimationFrame(rafId)
      rafId = undefined
    }
    if (motion?.matches) {
      drawAll(Date.now())
      return
    }
    if (motion && visibleRows.size > 0 && document.visibilityState !== 'hidden') {
      drawAll(Date.now())
      rafId = requestAnimationFrame(tick)
    }
  }

  return {
    start() {
      motion = window.matchMedia('(prefers-reduced-motion: reduce)')
      motion.addEventListener('change', sync)
      document.addEventListener('visibilitychange', sync)
      if (typeof IntersectionObserver !== 'undefined') {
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
      } else {
        for (const row of rows.keys()) {
          visibleRows.add(row)
        }
        sync()
      }
      return () => {
        observer?.disconnect()
        observer = undefined
        motion?.removeEventListener('change', sync)
        motion = undefined
        document.removeEventListener('visibilitychange', sync)
        visibleRows.clear()
        if (rafId !== undefined) {
          cancelAnimationFrame(rafId)
          rafId = undefined
        }
      }
    },
    register(el: Element, draw: RowDraw) {
      const existed = rows.has(el)
      rows.set(el, draw)
      if (!existed) {
        if (observer) {
          observer.observe(el)
        } else {
          visibleRows.add(el)
        }
      }
      draw(Date.now())
      if (visibleRows.has(el) && rafId === undefined && !motion?.matches) {
        sync()
      }
    },
    unregister(el: Element) {
      observer?.unobserve(el)
      rows.delete(el)
      visibleRows.delete(el)
      if (visibleRows.size === 0 && rafId !== undefined) {
        cancelAnimationFrame(rafId)
        rafId = undefined
      }
    },
    invalidate() {
      if (document.visibilityState === 'hidden') {
        return
      }
      drawAll(Date.now())
    }
  }
}

type Scheduler = ReturnType<typeof createSparklineScheduler>

const SchedulerCtx = createContext<Scheduler | null>(null)
const StoreCtx = createContext<NetworkTrafficSeriesStore | null>(null)

export function NetworkLiveSparklineProvider({
  store,
  visible,
  children
}: {
  store: NetworkTrafficSeriesStore
  visible: boolean
  children: ReactNode
}): React.JSX.Element {
  const schedulerRef = useRef<Scheduler | null>(null)
  if (!schedulerRef.current) {
    schedulerRef.current = createSparklineScheduler()
  }
  const scheduler = schedulerRef.current

  useLayoutEffect(() => {
    if (!visible) {
      return
    }
    const stopScheduler = scheduler.start()
    const unsubscribeStore = store.subscribe(() => scheduler.invalidate())
    return () => {
      unsubscribeStore()
      stopScheduler()
    }
  }, [scheduler, store, visible])

  return (
    <StoreCtx.Provider value={store}>
      <SchedulerCtx.Provider value={scheduler}>{children}</SchedulerCtx.Provider>
    </StoreCtx.Provider>
  )
}

function buildPathD(segments: readonly (readonly { x: number; y: number }[])[]): string {
  const parts: string[] = []
  for (const segment of segments) {
    if (segment.length === 0) {
      continue
    }
    if (segment.length === 1) {
      const p = segment[0]!
      parts.push(
        `M ${Math.max(0, p.x - 1).toFixed(1)} ${p.y.toFixed(1)} L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
      )
      continue
    }
    parts.push(
      segment
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ')
    )
  }
  return parts.join(' ')
}

function relativeAgeText(
  sampleAt: number | null,
  now: number,
  t: ReturnType<typeof useTranslate>
): string {
  if (!sampleAt) {
    return ''
  }
  const deltaSec = Math.max(0, Math.round((now - sampleAt) / 1000))
  if (deltaSec <= 1) {
    return t('components.rightSidebar.network.sparkJustNow', 'just now')
  }
  return t('components.rightSidebar.network.sparkSecondsAgo', '{{seconds}}s ago', {
    seconds: deltaSec
  })
}

export function NetworkLiveSparkline({
  seriesId,
  label,
  blocked = false,
  disconnected = false,
  className
}: {
  seriesId: string
  label: string
  blocked?: boolean
  disconnected?: boolean
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const scheduler = useContext(SchedulerCtx)
  const store = useContext(StoreCtx)
  const rootRef = useRef<HTMLSpanElement | null>(null)
  const pathRef = useRef<SVGPathElement | null>(null)
  const dotRef = useRef<SVGCircleElement | null>(null)
  const emptyRef = useRef<HTMLSpanElement | null>(null)

  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el || !scheduler || !store || blocked) {
      return
    }
    const draw = (nowMs: number): void => {
      const snap = store.getSnapshot(seriesId, nowMs)
      const path = pathRef.current
      const dot = dotRef.current
      const empty = emptyRef.current
      if (!path || !dot || !empty) {
        return
      }
      if (snap.samples.length === 0) {
        path.setAttribute('d', '')
        dot.style.opacity = '0'
        empty.style.display = 'inline'
        el.dataset.sparkState = 'empty'
        el.title = `${label}: —`
        return
      }
      empty.style.display = 'none'
      const { segments, endPoint } = buildSparklineSegments(
        snap.samples,
        nowMs,
        SPARK_WIDTH - 4,
        SPARK_HEIGHT,
        snap.yMaxBps
      )
      const d = buildPathD(segments)
      path.setAttribute('d', d)
      const isMuted = disconnected || snap.idleFade >= 0.85
      el.dataset.sparkState = disconnected ? 'disconnected' : isMuted ? 'idle' : 'active'
      path.style.color = isMuted ? 'var(--network-spark-idle)' : 'var(--network-spark-active)'
      dot.style.color = isMuted ? 'var(--network-spark-idle)' : 'var(--network-spark-active)'
      if (endPoint) {
        dot.setAttribute('cx', endPoint.x.toFixed(1))
        dot.setAttribute('cy', endPoint.y.toFixed(1))
        dot.style.opacity = disconnected ? '0.45' : '1'
      } else {
        dot.style.opacity = '0'
      }

      const rateText = disconnected
        ? t('components.rightSidebar.network.sparkPaused', 'Paused (proxy unavailable)')
        : formatLiveRate(snap.latestRateBps)
      const age = relativeAgeText(snap.latestSampleAt, nowMs, t)
      el.title = age ? `${label} · ${rateText} (${age})` : `${label} · ${rateText}`
    }

    scheduler.register(el, draw)
    return () => scheduler.unregister(el)
  }, [blocked, disconnected, label, scheduler, seriesId, store, t])

  if (blocked) {
    return (
      <span
        data-network-sparkline-blocked=""
        className={cn(
          'inline-flex h-[22px] w-[78px] items-center justify-center text-[12px] font-medium text-[var(--network-warn-text)]',
          className
        )}
      >
        {t('components.rightSidebar.network.rowBlocked', 'Blocked')}
      </span>
    )
  }

  return (
    <span
      ref={rootRef}
      tabIndex={0}
      role="img"
      aria-label={label}
      data-network-sparkline=""
      data-spark-series={seriesId}
      className={cn(
        'relative inline-flex h-[22px] w-[78px] items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
    >
      <svg
        width={SPARK_WIDTH}
        height={SPARK_HEIGHT}
        viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
        fill="none"
        aria-hidden
        className="overflow-visible"
      >
        <path
          ref={pathRef}
          stroke="currentColor"
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="transition-[color] duration-300 motion-reduce:transition-none"
        />
        <circle
          ref={dotRef}
          r={END_DOT_RADIUS}
          fill="currentColor"
          className="transition-[color,opacity] duration-300 motion-reduce:transition-none"
        />
      </svg>
      <span
        ref={emptyRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-muted-foreground"
        style={{ display: 'none' }}
      >
        —
      </span>
    </span>
  )
}

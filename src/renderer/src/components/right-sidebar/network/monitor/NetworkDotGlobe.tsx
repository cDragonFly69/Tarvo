import { useEffect, useMemo, useRef } from 'react'
import type { NetworkEgress } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { NetworkEgressFreshness } from './network-monitor-state'
import {
  computeGlobeGeometry,
  computeTargetCamera,
  easeOutCubic,
  getWorldLandUnitVectors,
  interpolateCamera,
  projectOrthographic,
  resolveEgressCoordinates,
  type GlobeCamera
} from './network-dot-globe-math'

const FADE_IN_MS = 380
const ROTATE_MS = 600
const PULSE_MS = 650
const DEG_TO_RAD = Math.PI / 180

function readCssColor(el: HTMLElement | null, variable: string, fallback: string): string {
  if (!el || typeof window === 'undefined') {
    return fallback
  }
  const value = window.getComputedStyle(el).getPropertyValue(variable).trim()
  return value || fallback
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function NetworkDotGlobe({
  egress,
  freshness,
  ipMasked,
  width = 120,
  height = 108,
  className
}: {
  egress: NetworkEgress | null
  freshness: NetworkEgressFreshness
  ipMasked: boolean
  width?: number
  height?: number
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const resolved = useMemo(() => resolveEgressCoordinates(egress, ipMasked), [egress, ipMasked])
  const targetCamera = useMemo(() => computeTargetCamera(resolved), [resolved])

  const animRef = useRef<{
    currentCamera: GlobeCamera
    fromCamera: GlobeCamera
    toCamera: GlobeCamera
    lastLocationKey: string | null
    hasPaintedOnce: boolean
    rotateStartAt: number | null
    fadeStartAt: number | null
    pulseStartAt: number | null
    rafId: number | null
  }>({
    currentCamera: targetCamera,
    fromCamera: targetCamera,
    toCamera: targetCamera,
    lastLocationKey: null,
    hasPaintedOnce: false,
    rotateStartAt: null,
    fadeStartAt: null,
    pulseStartAt: null,
    rafId: null
  })

  const stateKind =
    !resolved || freshness === 'none'
      ? 'neutral'
      : freshness === 'last-known'
        ? 'last-known'
        : 'live'

  const ariaLabel = useMemo(() => {
    if (ipMasked || !resolved) {
      return t('components.rightSidebar.network.globeNeutralLabel', 'Exit globe preview')
    }
    if (freshness === 'last-known') {
      return t(
        'components.rightSidebar.network.globeLastKnownLabel',
        'Last known exit location on globe'
      )
    }
    if (resolved.precision === 'country') {
      return t(
        'components.rightSidebar.network.globeCountryLabel',
        'Exit region on globe (country-level accuracy)'
      )
    }
    return t('components.rightSidebar.network.globeLiveLabel', 'Current exit location on globe')
  }, [freshness, ipMasked, resolved, t])

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas) {
      return
    }
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null
    if (!ctx) {
      return
    }

    const anim = animRef.current
    const reduced = prefersReducedMotion()
    const now = performance.now()
    const nextKey = resolved?.locationKey ?? null

    if (anim.rafId !== null) {
      cancelAnimationFrame(anim.rafId)
      anim.rafId = null
    }

    if (ipMasked) {
      // Snap immediately to neutral default view without rotating to avoid leaking direction hints.
      anim.hasPaintedOnce = true
      anim.currentCamera = targetCamera
      anim.fromCamera = targetCamera
      anim.toCamera = targetCamera
      anim.lastLocationKey = null
      anim.rotateStartAt = null
      anim.fadeStartAt = null
      anim.pulseStartAt = null
    } else if (!anim.hasPaintedOnce) {
      anim.hasPaintedOnce = true
      anim.currentCamera = targetCamera
      anim.fromCamera = targetCamera
      anim.toCamera = targetCamera
      anim.lastLocationKey = nextKey
      anim.fadeStartAt = reduced ? null : now
      anim.pulseStartAt = !reduced && stateKind === 'live' && resolved ? now + 120 : null
    } else if (nextKey !== anim.lastLocationKey) {
      const sameLocation =
        nextKey !== null && anim.lastLocationKey !== null && nextKey === anim.lastLocationKey
      anim.lastLocationKey = nextKey
      if (!sameLocation) {
        if (reduced) {
          anim.currentCamera = targetCamera
          anim.fromCamera = targetCamera
          anim.toCamera = targetCamera
          anim.rotateStartAt = null
          anim.pulseStartAt = null
        } else {
          anim.fromCamera = anim.currentCamera
          anim.toCamera = targetCamera
          anim.rotateStartAt = now
          anim.pulseStartAt = stateKind === 'live' && resolved ? now + ROTATE_MS * 0.72 : null
        }
      }
    }

    const unitLand = getWorldLandUnitVectors()
    const landCount = unitLand.length / 3
    const geometry = computeGlobeGeometry(width, height)

    const drawFrame = (timestamp: number): void => {
      const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
      const pixelW = Math.round(width * dpr)
      const pixelH = Math.round(height * dpr)
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW
        canvas.height = pixelH
      }

      let needsNextFrame = false

      // 1. Update camera rotation if transitioning between regions.
      if (anim.rotateStartAt !== null) {
        const rawT = (timestamp - anim.rotateStartAt) / ROTATE_MS
        if (rawT >= 1) {
          anim.currentCamera = anim.toCamera
          anim.rotateStartAt = null
        } else {
          anim.currentCamera = interpolateCamera(anim.fromCamera, anim.toCamera, rawT)
          needsNextFrame = true
        }
      }

      // 2. Compute fade-in alpha (first fix only).
      let globeAlpha = 1
      if (anim.fadeStartAt !== null) {
        const fadeT = (timestamp - anim.fadeStartAt) / FADE_IN_MS
        if (fadeT >= 1) {
          anim.fadeStartAt = null
        } else {
          globeAlpha = easeOutCubic(fadeT)
          needsNextFrame = true
        }
      }

      // 3. Compute one-shot marker pulse (650ms).
      let pulseProgress: number | null = null
      if (anim.pulseStartAt !== null) {
        const rawPulse = (timestamp - anim.pulseStartAt) / PULSE_MS
        if (rawPulse >= 1) {
          anim.pulseStartAt = null
        } else {
          if (rawPulse >= 0) {
            pulseProgress = rawPulse
          }
          needsNextFrame = true
        }
      }

      const dotColor = readCssColor(container, '--network-globe-dot', '#9DA3AE')
      const liveColor = readCssColor(container, '--network-status-ok-dot', '#18A36E')
      const lastKnownColor = readCssColor(container, '--network-globe-muted-pin', '#8C929C')

      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, width, height)

      // Precompute camera trig for fast orthographic dot projection + back-face culling.
      const cLat = anim.currentCamera.centerLat * DEG_TO_RAD
      const cLon = anim.currentCamera.centerLon * DEG_TO_RAD
      const sinCLat = Math.sin(cLat)
      const cosCLat = Math.cos(cLat)
      const sinCLon = Math.sin(cLon)
      const cosCLon = Math.cos(cLon)

      ctx.fillStyle = dotColor
      for (let i = 0; i < landCount; i++) {
        const ux = unitLand[i * 3]!
        const uy = unitLand[i * 3 + 1]!
        const uz = unitLand[i * 3 + 2]!

        // Rotate unit vector by -cLon around Y, then by -cLat around X.
        const rx = ux * cosCLon - uz * sinCLon
        const rz0 = ux * sinCLon + uz * cosCLon
        const ry = uy * cosCLat - rz0 * sinCLat
        const depth = uy * sinCLat + rz0 * cosCLat

        if (depth <= 0.02) {
          continue
        }
        const sx = geometry.cx + geometry.radius * rx
        const sy = geometry.cy - geometry.radius * ry
        if (sx < -2 || sx > width + 2 || sy < -2 || sy > height + 2) {
          continue
        }

        // Gentle edge fade near horizon.
        const edgeFade = Math.min(1, depth * 2.2)
        ctx.globalAlpha = globeAlpha * (0.28 + 0.56 * edgeFade)
        ctx.beginPath()
        ctx.arc(sx, sy, 0.8, 0, Math.PI * 2)
        ctx.fill()
      }

      // Draw exit marker using the exact same projection, center, and radius.
      if (resolved && stateKind !== 'neutral') {
        const marker = projectOrthographic(resolved.lat, resolved.lon, anim.currentCamera, geometry)
        if (marker.visible) {
          const mx = Math.max(10, Math.min(width - 10, marker.x))
          const my = Math.max(10, Math.min(height - 10, marker.y))

          if (stateKind === 'live') {
            if (resolved.precision === 'country') {
              // Country-only precision: soft translucent region ring, no deceptive pinpoint.
              ctx.globalAlpha = globeAlpha * 0.22
              ctx.fillStyle = liveColor
              ctx.beginPath()
              ctx.arc(mx, my, 9, 0, Math.PI * 2)
              ctx.fill()

              ctx.globalAlpha = globeAlpha * 0.85
              ctx.strokeStyle = liveColor
              ctx.lineWidth = 1.25
              ctx.beginPath()
              ctx.arc(mx, my, 4.5, 0, Math.PI * 2)
              ctx.stroke()
            } else {
              // One-shot expanding pulse ring (650ms) on first fix or region change.
              if (pulseProgress !== null) {
                const eased = easeOutCubic(pulseProgress)
                ctx.globalAlpha = (1 - eased) * 0.42
                ctx.strokeStyle = liveColor
                ctx.lineWidth = 1.4
                ctx.beginPath()
                ctx.arc(mx, my, 3 + eased * 11, 0, Math.PI * 2)
                ctx.stroke()
              }
              // Static low-opacity outer halo + 5.5px solid green dot.
              ctx.globalAlpha = globeAlpha * 0.22
              ctx.fillStyle = liveColor
              ctx.beginPath()
              ctx.arc(mx, my, 5.5, 0, Math.PI * 2)
              ctx.fill()

              ctx.globalAlpha = globeAlpha
              ctx.fillStyle = liveColor
              ctx.beginPath()
              ctx.arc(mx, my, 2.75, 0, Math.PI * 2)
              ctx.fill()
            }
          } else if (stateKind === 'last-known') {
            // Disconnected with historical location: gray dot, no halo, no pulse.
            ctx.globalAlpha = globeAlpha * 0.9
            ctx.fillStyle = lastKnownColor
            ctx.beginPath()
            ctx.arc(mx, my, 2.6, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }

      ctx.restore()

      anim.rafId = needsNextFrame ? requestAnimationFrame(drawFrame) : null
    }

    drawFrame(now)

    return () => {
      if (anim.rafId !== null) {
        cancelAnimationFrame(anim.rafId)
        anim.rafId = null
      }
    }
  }, [height, ipMasked, resolved, stateKind, targetCamera, width])

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      data-network-dot-globe=""
      data-globe-state={stateKind}
      data-globe-precision={resolved?.precision ?? 'none'}
      data-globe-marker-visible={resolved && stateKind !== 'neutral' ? 'true' : 'false'}
      className={cn('pointer-events-none relative shrink-0 select-none overflow-hidden', className)}
      style={{ width, height }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        className="block h-full w-full"
        style={{ width, height }}
      />
    </div>
  )
}

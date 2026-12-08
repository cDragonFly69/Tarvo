import { useEffect, useRef, useState } from 'react'

export type QuotaVisualTier = 'green' | 'amber' | 'low' | 'critical-dashed' | 'depleted' | 'failed'

export const QUOTA_FIRST_LOAD_MS = 600
export const QUOTA_CONSUME_MS = 460
export const QUOTA_RECOVER_MS = 680

type RgbTuple = readonly [number, number, number]

const RGB_GREEN: RgbTuple = [16, 185, 129]
const RGB_AMBER: RgbTuple = [245, 158, 11]
const RGB_CORAL: RgbTuple = [249, 115, 22]
const RGB_RED: RgbTuple = [239, 68, 68]
const RGB_GREY: RgbTuple = [148, 163, 184]

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpRgb(c1: RgbTuple, c2: RgbTuple, t: number): RgbTuple {
  const k = Math.max(0, Math.min(1, t))
  return [
    Math.round(lerp(c1[0], c2[0], k)),
    Math.round(lerp(c1[1], c2[1], k)),
    Math.round(lerp(c1[2], c2[2], k))
  ]
}

function formatRgb(rgb: RgbTuple, alpha = 1): string {
  return alpha >= 1
    ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
    : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`
}

export function clampRemainingPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, Math.min(100, value))
}

/**
 * Resolve discrete visual tier from remaining allowance (0..100) and fetch failure flag:
 * - failed: grey dashed ring + "--"
 * - 0%: disabled grey solid
 * - 1%..15%: warning red dashed remaining arc
 * - 16%..30%: coral-red solid transition
 * - 31%..60%: amber-orange solid
 * - 61%..100%: emerald green solid
 */
export function resolveQuotaVisualTier(
  remainingPercent: number | null,
  isFailed = false
): QuotaVisualTier {
  if (isFailed) {
    return 'failed'
  }
  if (remainingPercent === null) {
    return 'depleted'
  }
  const rem = clampRemainingPercent(remainingPercent)
  if (rem <= 0) {
    return 'depleted'
  }
  if (rem <= 15) {
    return 'critical-dashed'
  }
  if (rem <= 30) {
    return 'low'
  }
  if (rem <= 60) {
    return 'amber'
  }
  return 'green'
}

/** Crisp stroke/fill color per remaining-quota tier (CSS stroke transition handles smooth cross-fade). */
export function interpolateQuotaColor(remainingPercent: number, isFailed = false): string {
  if (isFailed) {
    return formatRgb(RGB_GREY, 0.68)
  }
  const p = clampRemainingPercent(remainingPercent)
  if (p <= 0) {
    return formatRgb(RGB_GREY, 0.36)
  }
  if (p <= 15) {
    return formatRgb(RGB_RED)
  }
  if (p <= 30) {
    return formatRgb(lerpRgb(RGB_RED, RGB_CORAL, (p - 15) / 15))
  }
  if (p <= 60) {
    return formatRgb(RGB_AMBER)
  }
  return formatRgb(RGB_GREEN)
}

/**
 * Build an even-length SVG stroke-dasharray that draws `dashLength` / `gapLength` segments ONLY
 * across `[0 .. arcLength]` from the circle's start angle, followed by a single trailing gap
 * covering the rest of `circumference`. Avoids SVG `<mask>` local-transform double-rotation flips.
 */
export function buildBoundedArcDashArray(
  arcLength: number,
  circumference: number,
  dashLength: number,
  gapLength: number
): string {
  const clampedArc = Math.max(0, Math.min(circumference, arcLength))
  if (clampedArc <= 0.1) {
    return `0 ${Number(circumference.toFixed(2))}`
  }
  const segments: number[] = []
  let cursor = 0
  while (cursor < clampedArc - 1e-3) {
    const dash = Math.min(dashLength, clampedArc - cursor)
    segments.push(Number(dash.toFixed(2)))
    cursor += dash
    if (cursor < clampedArc - 1e-3) {
      const gap = Math.min(gapLength, clampedArc - cursor)
      cursor += gap
      if (cursor < clampedArc - 1e-3) {
        segments.push(Number(gap.toFixed(2)))
      }
    }
  }
  const used = segments.reduce((acc, value) => acc + value, 0)
  const trailingGap = Math.max(circumference, circumference * 2 - used)
  segments.push(Number(trailingGap.toFixed(2)))
  return segments.join(' ')
}

function shouldSkipQuotaTween(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return true
  }
  if (
    document.getElementById('component-fixture-frame') ||
    document.documentElement.hasAttribute('data-fixture-state')
  ) {
    return true
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }
  return false
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3
}

export type QuotaMotionState = {
  value: number | null
  recoverySweep: number
  breatheKey: number
  recoverKey: number
}

/**
 * Animates a remaining-quota percentage (0..100):
 * - First load: 0 -> initial value over 600ms
 * - Consumption: smooth counter-clockwise shrink + rolling readout (460ms)
 * - Recovery (> +3% jump): clockwise refill (680ms) + single highlight sweep (0..1)
 * - Entering 1%..15%: increments `breatheKey` once to trigger a 2-cycle soft red glow
 */
export function useAnimatedQuotaRemaining(
  targetRemaining: number | null,
  enabled = true
): QuotaMotionState {
  const skip = !enabled || shouldSkipQuotaTween()
  const clampedTarget = targetRemaining === null ? null : clampRemainingPercent(targetRemaining)

  const [state, setState] = useState<QuotaMotionState>(() => ({
    value: clampedTarget === null ? null : skip ? clampedTarget : 0,
    recoverySweep: 0,
    breatheKey: 0,
    recoverKey: 0
  }))

  const currentRef = useRef<number>(clampedTarget === null ? 0 : skip ? clampedTarget : 0)
  const initializedRef = useRef<boolean>(clampedTarget !== null && skip)
  const wasNearDepletionRef = useRef<boolean>(
    clampedTarget !== null && clampedTarget > 0 && clampedTarget <= 15
  )

  useEffect(() => {
    if (clampedTarget === null) {
      initializedRef.current = false
      wasNearDepletionRef.current = false
      currentRef.current = 0
      setState((prev) => (prev.value === null ? prev : { ...prev, value: null, recoverySweep: 0 }))
      return
    }

    const inNearDepletion = clampedTarget > 0 && clampedTarget <= 15
    const triggerBreathe = inNearDepletion && !wasNearDepletionRef.current
    wasNearDepletionRef.current = inNearDepletion

    if (skip || shouldSkipQuotaTween()) {
      initializedRef.current = true
      currentRef.current = clampedTarget
      setState((prev) => ({
        value: clampedTarget,
        recoverySweep: 0,
        breatheKey: triggerBreathe ? prev.breatheKey + 1 : prev.breatheKey,
        recoverKey: prev.recoverKey
      }))
      return
    }

    const isFirstLoad = !initializedRef.current
    initializedRef.current = true
    const fromValue = isFirstLoad ? 0 : currentRef.current
    const delta = clampedTarget - fromValue

    if (!isFirstLoad && Math.abs(delta) < 0.2) {
      currentRef.current = clampedTarget
      setState((prev) => ({
        ...prev,
        value: clampedTarget,
        recoverySweep: 0,
        breatheKey: triggerBreathe ? prev.breatheKey + 1 : prev.breatheKey
      }))
      return
    }

    const isRecovery = !isFirstLoad && delta > 3
    const duration = isFirstLoad
      ? QUOTA_FIRST_LOAD_MS
      : isRecovery
        ? QUOTA_RECOVER_MS
        : QUOTA_CONSUME_MS

    let rafId = 0
    const startAt = performance.now()

    setState((prev) => ({
      ...prev,
      breatheKey: triggerBreathe ? prev.breatheKey + 1 : prev.breatheKey,
      recoverKey: isRecovery ? prev.recoverKey + 1 : prev.recoverKey
    }))

    const tick = (now: number): void => {
      const progress = Math.min(1, Math.max(0, (now - startAt) / duration))
      const eased = easeOutCubic(progress)
      const nextVal = lerp(fromValue, clampedTarget, eased)
      currentRef.current = nextVal
      setState((prev) => ({
        ...prev,
        value: progress >= 1 ? clampedTarget : nextVal,
        recoverySweep: isRecovery && progress < 1 ? progress : 0
      }))
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
      }
    }
  }, [clampedTarget, skip])

  return state
}

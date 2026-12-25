// Adapted from Pulse (~/codeproject/api-use/Sources/Pulse/Panel/UsageRingView.swift),
// Copyright (c) 2026 qunqin24, Apache-2.0.
import React from 'react'
import { cn } from '@/lib/class-names'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { WEEKLY_WINDOW_MINUTES } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ProviderIcon } from './provider-usage-panel'
export { countAvailableQuotaAccounts } from './provider-quota-account-availability'
import {
  buildBoundedArcDashArray,
  clampRemainingPercent,
  interpolateQuotaColor,
  resolveQuotaVisualTier,
  useAnimatedQuotaRemaining
} from './quota-visual-spec'
import { primarySections, type UsageSection } from './usage-headline-sections'

const FIVE_HOUR_MINUTES = 300

function isFiveHourSection(section: UsageSection): boolean {
  const lower = section.label.toLowerCase()
  return (
    section.window.windowMinutes === FIVE_HOUR_MINUTES ||
    lower.includes('5h') ||
    lower.includes('five hour') ||
    lower.includes('5-hour')
  )
}

function isWeeklySection(section: UsageSection): boolean {
  const lower = section.label.toLowerCase()
  return (
    section.window.windowMinutes >= WEEKLY_WINDOW_MINUTES ||
    lower.includes('weekly') ||
    lower.includes('7d')
  )
}

export type ProviderQuotaRingPair = {
  outerUsedPercent: number | null
  innerUsedPercent: number | null
  hasReading: boolean
}

/** Pick outer (primary/5h) and inner (secondary/weekly) ring fractions from a provider snapshot. */
export function selectProviderQuotaRingPair(p: ProviderRateLimits): ProviderQuotaRingPair {
  if (p.status === 'unavailable') {
    return { outerUsedPercent: null, innerUsedPercent: null, hasReading: false }
  }
  const sections = primarySections(p)
  if (sections.length === 0) {
    return { outerUsedPercent: null, innerUsedPercent: null, hasReading: false }
  }
  if (p.provider === 'antigravity') {
    // Only show Gemini 5h (outer) and weekly (inner) on the ring; other model groups live in the hover card.
    const gemini = sections.filter((s) => s.label.toLowerCase().includes('gemini'))
    const pool = gemini.length > 0 ? gemini : sections
    const fiveHour =
      pool.find(isFiveHourSection) ??
      pool.find((s) => s.window.windowMinutes > 0 && s.window.windowMinutes < WEEKLY_WINDOW_MINUTES)
    const weekly = pool.find(isWeeklySection)
    if (fiveHour || weekly) {
      return {
        outerUsedPercent: fiveHour ? clampUsedPercent(fiveHour.window.usedPercent) : null,
        innerUsedPercent: weekly ? clampUsedPercent(weekly.window.usedPercent) : null,
        hasReading: true
      }
    }
  }
  const outer = clampUsedPercent(sections[0].window.usedPercent)
  const inner = sections.length > 1 ? clampUsedPercent(sections[1].window.usedPercent) : null
  return { outerUsedPercent: outer, innerUsedPercent: inner, hasReading: true }
}

/** True when a provider quota read failed or is unavailable with no cached windows to display. */
export function isProviderQuotaFetchFailed(p: ProviderRateLimits): boolean {
  if (p.status === 'unavailable') {
    return true
  }
  if (p.status !== 'error') {
    return false
  }
  return !selectProviderQuotaRingPair(p).hasReading
}

function renderQuotaRingLayer(opts: {
  keyPrefix: string
  center: number
  radius: number
  strokeWidth: number
  remainingPercent: number | null
  hasReading: boolean
  isFailed: boolean
  trackClassName: string
  errorDashArray: string
  redDashLength: number
  redGapLength: number
  recoverySweep: number
}): React.JSX.Element {
  const {
    keyPrefix,
    center,
    radius,
    strokeWidth,
    remainingPercent,
    hasReading,
    isFailed,
    trackClassName,
    errorDashArray,
    redDashLength,
    redGapLength,
    recoverySweep
  } = opts

  if (isFailed) {
    return (
      <circle
        key={`${keyPrefix}-failed`}
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth * 0.9}
        strokeDasharray={errorDashArray}
        strokeLinecap="butt"
        className="stroke-muted-foreground/70"
      />
    )
  }

  if (!hasReading || remainingPercent === null) {
    return (
      <circle
        key={`${keyPrefix}-idle`}
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        className={trackClassName}
      />
    )
  }

  const tier = resolveQuotaVisualTier(remainingPercent, false)
  if (tier === 'depleted') {
    return (
      <circle
        key={`${keyPrefix}-depleted`}
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        className="stroke-muted-foreground/35"
      />
    )
  }

  const circumference = 2 * Math.PI * radius
  const isRedDashed = tier === 'critical-dashed'
  const minFraction = isRedDashed ? 0.048 : 0.022
  const fraction = Math.max(minFraction, Math.min(1, remainingPercent / 100))
  const arcLength = circumference * fraction
  const dashOffset = circumference - arcLength
  const color = interpolateQuotaColor(remainingPercent, false)
  const rotation = `rotate(-90 ${center} ${center})`

  const shimmerVisible = recoverySweep > 0 && recoverySweep < 1
  const shimmerSpot = circumference * 0.16
  const shimmerOffset = circumference - arcLength * recoverySweep

  return (
    <React.Fragment key={`${keyPrefix}-active`}>
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        className={trackClassName}
      />
      {isRedDashed ? (
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="butt"
          strokeDasharray={buildBoundedArcDashArray(
            arcLength,
            circumference,
            redDashLength,
            redGapLength
          )}
          transform={rotation}
        />
      ) : (
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={rotation}
          className="transition-[stroke] duration-300 ease-out"
        />
      )}
      {shimmerVisible ? (
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          className="stroke-primary-foreground/85"
          strokeWidth={strokeWidth * 0.68}
          strokeLinecap="round"
          strokeDasharray={`${shimmerSpot} ${circumference}`}
          strokeDashoffset={shimmerOffset}
          transform={rotation}
          opacity={Math.sin(recoverySweep * Math.PI)}
        />
      ) : null}
    </React.Fragment>
  )
}

export function ProviderQuotaRing({
  provider,
  outerUsedPercent,
  innerUsedPercent,
  hasReading,
  isFailed = false,
  isFetching = false,
  size = 36,
  strokeScale = 1,
  showSecondary = true,
  className
}: {
  provider: ProviderRateLimits['provider']
  outerUsedPercent: number | null
  innerUsedPercent: number | null
  hasReading: boolean
  isFailed?: boolean
  isFetching?: boolean
  size?: number
  /** Multiplier for ring stroke thickness (default 1); >1 makes compact rings bolder. */
  strokeScale?: number
  /** Draw both outer and inner rings; false keeps only the primary quota ring. */
  showSecondary?: boolean
  className?: string
}): React.JSX.Element {
  const viewBox = 120
  const center = viewBox / 2
  const hasInner = showSecondary && !isFailed && innerUsedPercent !== null
  const scale = strokeScale ?? 1
  const outerStroke = 9.6 * scale
  const innerStroke = 8.4 * scale
  const outerRadius = scale > 1 ? 50 : 51
  const innerRadius = scale > 1 ? 35 : 37.5
  const iconSize =
    size >= 36
      ? hasInner
        ? 16
        : 18
      : Math.max(12, Math.round((size * (hasInner ? 0.42 : 0.5)) / 2) * 2)

  const outerRemainingTarget =
    hasReading && !isFailed && outerUsedPercent !== null
      ? clampRemainingPercent(100 - clampUsedPercent(outerUsedPercent))
      : null
  const innerRemainingTarget =
    hasReading && !isFailed && innerUsedPercent !== null
      ? clampRemainingPercent(100 - clampUsedPercent(innerUsedPercent))
      : null

  const outerMotion = useAnimatedQuotaRemaining(outerRemainingTarget, hasReading && !isFailed)
  const innerMotion = useAnimatedQuotaRemaining(innerRemainingTarget, hasReading && !isFailed)

  const outerDepleted =
    hasReading && !isFailed && outerMotion.value !== null && outerMotion.value <= 0
  const innerDepleted =
    hasReading && !isFailed && innerMotion.value !== null && innerMotion.value <= 0
  const allDepleted =
    hasReading &&
    !isFailed &&
    (outerDepleted || outerMotion.value === null) &&
    (!hasInner || innerDepleted)

  const breatheSeq = outerMotion.breatheKey + innerMotion.breatheKey
  const recoverSeq = outerMotion.recoverKey + innerMotion.recoverKey
  const motionEffectClass =
    recoverSeq > 0 && outerMotion.recoverySweep > 0
      ? 'quota-recovery-pulse'
      : breatheSeq > 0
        ? 'quota-near-depletion-breathe'
        : undefined

  return (
    <span
      key={motionEffectClass ? `${motionEffectClass}-${breatheSeq}-${recoverSeq}` : 'steady'}
      data-quota-ring-state={isFailed ? 'failed' : allDepleted ? 'depleted' : 'normal'}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center select-none',
        motionEffectClass,
        className
      )}
      style={{
        width: size,
        height: size,
        ...(motionEffectClass || isFetching ? { transform: 'translateZ(0)' } : {})
      }}
    >
      <svg
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        width={size}
        height={size}
        shapeRendering="geometricPrecision"
        aria-hidden="true"
        className={cn(
          'block shrink-0 overflow-visible transition-opacity duration-200',
          isFetching && 'animate-spin opacity-60 [animation-duration:1.4s]'
        )}
      >
        {renderQuotaRingLayer({
          keyPrefix: 'outer',
          center,
          radius: outerRadius,
          strokeWidth: outerStroke,
          remainingPercent: outerMotion.value,
          hasReading,
          isFailed,
          trackClassName: 'stroke-foreground/[0.11]',
          errorDashArray: '9.5 6.5',
          redDashLength: 5.6,
          redGapLength: 4,
          recoverySweep: outerMotion.recoverySweep
        })}
        {hasInner
          ? renderQuotaRingLayer({
              keyPrefix: 'inner',
              center,
              radius: innerRadius,
              strokeWidth: innerStroke,
              remainingPercent: innerMotion.value,
              hasReading,
              isFailed: false,
              trackClassName: 'stroke-foreground/[0.08]',
              errorDashArray: '8.5 6',
              redDashLength: 4.6,
              redGapLength: 3.4,
              recoverySweep: innerMotion.recoverySweep
            })
          : null}
      </svg>
      {isFailed ? (
        <span
          data-quota-ring-failed-mark
          className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-[10px] leading-none font-bold tracking-tight text-muted-foreground"
        >
          --
        </span>
      ) : (
        <span
          className={cn(
            'pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity',
            (!hasReading || allDepleted) && 'opacity-40 grayscale'
          )}
        >
          <ProviderIcon provider={provider} size={iconSize} className="block shrink-0" />
        </span>
      )}
    </span>
  )
}

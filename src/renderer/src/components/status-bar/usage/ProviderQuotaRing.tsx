// Adapted from Pulse (~/codeproject/api-use/Sources/Pulse/Panel/UsageRingView.swift),
// Copyright (c) 2026 qunqin24, Apache-2.0.
import React, { useId } from 'react'
import { cn } from '@/lib/class-names'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { WEEKLY_WINDOW_MINUTES } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ProviderIcon } from './provider-usage-panel'
import { getUsageHealthTone, type UsageHealthTone } from './usage-health-tone'
import { primarySections, type UsageSection } from './usage-headline-sections'

const RING_GRADIENT_STOPS: Record<UsageHealthTone, { start: string; end: string }> = {
  healthy: { start: '#34d399', end: '#10b981' },
  warning: { start: '#fbbf24', end: '#f59e0b' },
  urgent: { start: '#f87171', end: '#ef4444' }
}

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

type RingArcGeometry = {
  depleted: boolean
  circumference: number
  dashOffset: number
  tone: UsageHealthTone
}

function ringArcDash(usedPercent: number, radius: number): RingArcGeometry {
  const clamped = clampUsedPercent(usedPercent)
  const circumference = 2 * Math.PI * radius
  const depleted = clamped >= 100
  const remainingFraction = depleted ? 0 : Math.max(0.025, (100 - clamped) / 100)
  return {
    depleted,
    circumference,
    dashOffset: circumference * (1 - remainingFraction),
    tone: getUsageHealthTone(clamped)
  }
}

export function ProviderQuotaRing({
  provider,
  outerUsedPercent,
  innerUsedPercent,
  hasReading,
  isFetching = false,
  size = 36,
  className
}: {
  provider: ProviderRateLimits['provider']
  outerUsedPercent: number | null
  innerUsedPercent: number | null
  hasReading: boolean
  isFetching?: boolean
  size?: number
  className?: string
}): React.JSX.Element {
  const gradientPrefix = useId().replace(/:/g, '')
  // Supersampled 120x120 viewBox with bold rounded strokes and gradient fills for crisp, anti-aliased rings.
  const viewBox = 120
  const center = viewBox / 2
  const hasInner = innerUsedPercent !== null
  const outerRadius = 51
  const outerStroke = 9.6
  const innerRadius = 37.5
  const innerStroke = 8.4
  const iconSize = size >= 36 ? 15 : Math.round(size * (hasInner ? 0.38 : 0.45))

  const outerArc = outerUsedPercent !== null ? ringArcDash(outerUsedPercent, outerRadius) : null
  const innerArc = innerUsedPercent !== null ? ringArcDash(innerUsedPercent, innerRadius) : null
  const outerGradientId = `${gradientPrefix}-outer`
  const innerGradientId = `${gradientPrefix}-inner`

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center select-none',
        className
      )}
      style={{ width: size, height: size, transform: 'translateZ(0)' }}
    >
      <svg
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        width={size}
        height={size}
        shapeRendering="geometricPrecision"
        aria-hidden="true"
        className={cn(
          'block overflow-visible transition-opacity duration-200',
          isFetching && 'animate-spin opacity-60 [animation-duration:1.4s]'
        )}
      >
        <defs>
          {outerArc ? (
            <linearGradient id={outerGradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={RING_GRADIENT_STOPS[outerArc.tone].start} />
              <stop offset="100%" stopColor={RING_GRADIENT_STOPS[outerArc.tone].end} />
            </linearGradient>
          ) : null}
          {innerArc ? (
            <linearGradient id={innerGradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={RING_GRADIENT_STOPS[innerArc.tone].start} />
              <stop offset="100%" stopColor={RING_GRADIENT_STOPS[innerArc.tone].end} />
            </linearGradient>
          ) : null}
        </defs>
        <circle
          cx={center}
          cy={center}
          r={outerRadius}
          fill="none"
          strokeWidth={outerStroke}
          strokeDasharray={outerArc?.depleted ? '5.5 5.5' : undefined}
          className={
            outerArc?.depleted
              ? 'stroke-red-500/40 dark:stroke-red-400/40'
              : 'stroke-foreground/[0.11]'
          }
        />
        {outerArc && !outerArc.depleted ? (
          <circle
            cx={center}
            cy={center}
            r={outerRadius}
            fill="none"
            stroke={`url(#${outerGradientId})`}
            strokeWidth={outerStroke}
            strokeLinecap="round"
            strokeDasharray={outerArc.circumference}
            strokeDashoffset={outerArc.dashOffset}
            transform={`rotate(-90 ${center} ${center})`}
            className="transition-[stroke-dashoffset] duration-300"
          />
        ) : outerArc?.depleted ? (
          <circle
            cx={center}
            cy={center - outerRadius}
            r={outerStroke / 2}
            className="fill-red-500 dark:fill-red-400"
          />
        ) : null}
        {hasInner ? (
          <>
            <circle
              cx={center}
              cy={center}
              r={innerRadius}
              fill="none"
              strokeWidth={innerStroke}
              strokeDasharray={innerArc?.depleted ? '5 5' : undefined}
              className={
                innerArc?.depleted
                  ? 'stroke-red-500/40 dark:stroke-red-400/40'
                  : 'stroke-foreground/[0.08]'
              }
            />
            {innerArc && !innerArc.depleted ? (
              <circle
                cx={center}
                cy={center}
                r={innerRadius}
                fill="none"
                stroke={`url(#${innerGradientId})`}
                strokeWidth={innerStroke}
                strokeLinecap="round"
                strokeDasharray={innerArc.circumference}
                strokeDashoffset={innerArc.dashOffset}
                transform={`rotate(-90 ${center} ${center})`}
                className="transition-[stroke-dashoffset] duration-300"
              />
            ) : innerArc?.depleted ? (
              <circle
                cx={center}
                cy={center - innerRadius}
                r={innerStroke / 2}
                className="fill-red-500 dark:fill-red-400"
              />
            ) : null}
          </>
        ) : null}
      </svg>
      <span
        className={cn(
          'pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity',
          !hasReading && 'opacity-40'
        )}
      >
        <ProviderIcon provider={provider} size={iconSize} />
      </span>
    </span>
  )
}

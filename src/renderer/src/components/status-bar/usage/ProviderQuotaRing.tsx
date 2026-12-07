// Adapted from Pulse (~/codeproject/api-use/Sources/Pulse/Panel/UsageRingView.swift),
// Copyright (c) 2026 qunqin24, Apache-2.0.
import React from 'react'
import { cn } from '@/lib/class-names'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ProviderIcon } from './provider-usage-panel'
import { getUsageHealthTone, type UsageHealthTone } from './usage-health-tone'
import { primarySections } from './usage-headline-sections'

const RING_STROKE_CLASS: Record<UsageHealthTone, string> = {
  healthy: 'stroke-emerald-500/90 dark:stroke-emerald-400/90',
  warning: 'stroke-amber-500/90 dark:stroke-amber-400/90',
  urgent: 'stroke-red-500/90 dark:stroke-red-400/90'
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
  if (p.provider === 'antigravity' && sections.length >= 2) {
    // Group Antigravity's 5h/weekly buckets by tightest Gemini vs Claude/GPT or first two windows.
    const gemini = sections.filter((s) => s.label.toLowerCase().includes('gemini'))
    const claudeGpt = sections.filter(
      (s) => s.label.toLowerCase().includes('claude') || s.label.toLowerCase().includes('gpt')
    )
    if (gemini.length > 0 && claudeGpt.length > 0) {
      const outer = Math.max(...gemini.map((s) => clampUsedPercent(s.window.usedPercent)))
      const inner = Math.max(...claudeGpt.map((s) => clampUsedPercent(s.window.usedPercent)))
      return { outerUsedPercent: outer, innerUsedPercent: inner, hasReading: true }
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
  strokeClass: string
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
    strokeClass: RING_STROKE_CLASS[getUsageHealthTone(clamped)]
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
  // Supersampled 120x120 viewBox with geometricPrecision eliminates thin-stroke stair-stepping on macOS.
  const viewBox = 120
  const center = viewBox / 2
  const hasInner = innerUsedPercent !== null
  const outerRadius = 52
  const outerStroke = 7.5
  const innerRadius = 40
  const innerStroke = 6.5
  const iconSize = size >= 36 ? 15 : Math.round(size * (hasInner ? 0.39 : 0.46))

  const outerArc = outerUsedPercent !== null ? ringArcDash(outerUsedPercent, outerRadius) : null
  const innerArc = innerUsedPercent !== null ? ringArcDash(innerUsedPercent, innerRadius) : null

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center select-none',
        className
      )}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        width={size}
        height={size}
        shapeRendering="geometricPrecision"
        aria-hidden="true"
        className={cn(
          'block transition-opacity duration-200',
          isFetching && 'animate-spin opacity-60 [animation-duration:1.4s]'
        )}
      >
        <circle
          cx={center}
          cy={center}
          r={outerRadius}
          fill="none"
          strokeWidth={outerStroke}
          strokeDasharray={outerArc?.depleted ? '5 5' : undefined}
          className={
            outerArc?.depleted ? 'stroke-red-500/40 dark:stroke-red-400/40' : 'stroke-foreground/12'
          }
        />
        {outerArc && !outerArc.depleted ? (
          <circle
            cx={center}
            cy={center}
            r={outerRadius}
            fill="none"
            strokeWidth={outerStroke}
            strokeLinecap="round"
            strokeDasharray={outerArc.circumference}
            strokeDashoffset={outerArc.dashOffset}
            transform={`rotate(-90 ${center} ${center})`}
            className={cn('transition-[stroke-dashoffset] duration-300', outerArc.strokeClass)}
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
              strokeDasharray={innerArc?.depleted ? '4.5 4.5' : undefined}
              className={
                innerArc?.depleted
                  ? 'stroke-red-500/40 dark:stroke-red-400/40'
                  : 'stroke-foreground/8'
              }
            />
            {innerArc && !innerArc.depleted ? (
              <circle
                cx={center}
                cy={center}
                r={innerRadius}
                fill="none"
                strokeWidth={innerStroke}
                strokeLinecap="round"
                strokeDasharray={innerArc.circumference}
                strokeDashoffset={innerArc.dashOffset}
                transform={`rotate(-90 ${center} ${center})`}
                className={cn('transition-[stroke-dashoffset] duration-300', innerArc.strokeClass)}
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

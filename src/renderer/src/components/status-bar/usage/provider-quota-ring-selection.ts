import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { WEEKLY_WINDOW_MINUTES } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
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
    (section.window.windowMinutes >= WEEKLY_WINDOW_MINUTES &&
      section.window.windowMinutes < WEEKLY_WINDOW_MINUTES * 2) ||
    lower.includes('weekly') ||
    lower.includes('7d')
  )
}

function isMonthlySection(section: UsageSection): boolean {
  const lower = section.label.toLowerCase()
  return (
    section.window.windowMinutes >= WEEKLY_WINDOW_MINUTES * 2 ||
    lower.includes('monthly') ||
    lower.includes('30d')
  )
}

export type ProviderQuotaRingWindow = 'short' | 'weekly' | 'monthly'

export type ProviderQuotaRingPair = {
  outerUsedPercent: number | null
  innerUsedPercent: number | null
  hasReading: boolean
}

export type DynamicProviderQuotaRingPair = ProviderQuotaRingPair & {
  activeWindow: ProviderQuotaRingWindow | null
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

/**
 * Dynamically pick outer/inner ring values by provider activity:
 * - Active (in use): prefer 5h (short) on the outer ring, weekly/monthly on the inner ring.
 * - Idle (not in use): prefer 7d (weekly) on the outer ring, 5h on the inner ring.
 */
export function selectDynamicProviderQuotaRingPair(
  p: ProviderRateLimits,
  isActive: boolean
): DynamicProviderQuotaRingPair {
  if (p.status === 'unavailable') {
    return {
      outerUsedPercent: null,
      innerUsedPercent: null,
      hasReading: false,
      activeWindow: null
    }
  }
  const sections = primarySections(p)
  if (sections.length === 0) {
    return {
      outerUsedPercent: null,
      innerUsedPercent: null,
      hasReading: false,
      activeWindow: null
    }
  }
  const pool =
    p.provider === 'antigravity'
      ? (() => {
          const gemini = sections.filter((s) => s.label.toLowerCase().includes('gemini'))
          return gemini.length > 0 ? gemini : sections
        })()
      : sections

  const shortSection =
    pool.find(isFiveHourSection) ??
    pool.find(
      (s) => s.window.windowMinutes > 0 && s.window.windowMinutes < WEEKLY_WINDOW_MINUTES
    ) ??
    null
  const weeklySection = pool.find(isWeeklySection) ?? null
  const monthlySection = pool.find((s) => !isWeeklySection(s) && isMonthlySection(s)) ?? null

  if (isActive) {
    if (shortSection) {
      const secondary = weeklySection ?? monthlySection
      return {
        outerUsedPercent: clampUsedPercent(shortSection.window.usedPercent),
        innerUsedPercent: secondary ? clampUsedPercent(secondary.window.usedPercent) : null,
        hasReading: true,
        activeWindow: 'short'
      }
    }
    if (weeklySection) {
      return {
        outerUsedPercent: clampUsedPercent(weeklySection.window.usedPercent),
        innerUsedPercent: null,
        hasReading: true,
        activeWindow: 'weekly'
      }
    }
    if (monthlySection) {
      return {
        outerUsedPercent: clampUsedPercent(monthlySection.window.usedPercent),
        innerUsedPercent: null,
        hasReading: true,
        activeWindow: 'monthly'
      }
    }
  } else {
    if (weeklySection) {
      return {
        outerUsedPercent: clampUsedPercent(weeklySection.window.usedPercent),
        innerUsedPercent: shortSection ? clampUsedPercent(shortSection.window.usedPercent) : null,
        hasReading: true,
        activeWindow: 'weekly'
      }
    }
    if (monthlySection) {
      return {
        outerUsedPercent: clampUsedPercent(monthlySection.window.usedPercent),
        innerUsedPercent: shortSection ? clampUsedPercent(shortSection.window.usedPercent) : null,
        hasReading: true,
        activeWindow: 'monthly'
      }
    }
    if (shortSection) {
      return {
        outerUsedPercent: clampUsedPercent(shortSection.window.usedPercent),
        innerUsedPercent: null,
        hasReading: true,
        activeWindow: 'short'
      }
    }
  }

  const outer = clampUsedPercent(pool[0].window.usedPercent)
  const inner = pool.length > 1 ? clampUsedPercent(pool[1].window.usedPercent) : null
  const fallbackWindow: ProviderQuotaRingWindow = isWeeklySection(pool[0])
    ? 'weekly'
    : isMonthlySection(pool[0])
      ? 'monthly'
      : 'short'
  return {
    outerUsedPercent: outer,
    innerUsedPercent: inner,
    hasReading: true,
    activeWindow: fallbackWindow
  }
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

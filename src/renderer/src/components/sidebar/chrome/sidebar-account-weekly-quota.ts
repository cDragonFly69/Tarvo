import { getDisplayedUsagePercentage } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  getUsageWindowSections,
  hasUsageData,
  WEEKLY_WINDOW_MINUTES
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type {
  ProviderRateLimits,
  RateLimitBucket
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'

/** Remaining weekly allowance at or below this percent gets the low-quota hint. */
export const LOW_QUOTA_THRESHOLD_PERCENT = 5

export type WeeklyQuotaStatus = 'normal' | 'low' | 'exhausted'

export type AccountWeeklyQuotaStatus = {
  weeklyRemainingPercent: number | null
  status: WeeklyQuotaStatus
}

export type SidebarAccountListEntry = {
  account: ProviderQuotaAccountEntry
  weekly: AccountWeeklyQuotaStatus
}

export type SidebarAccountListGroups = {
  available: SidebarAccountListEntry[]
  exhausted: SidebarAccountListEntry[]
}

export function isWeeklyQuotaLabel(label: string): boolean {
  const lower = label.toLowerCase()
  return lower.includes('weekly') || lower.includes('7d') || label.includes('每周')
}

const WEEKLY_WINDOW_UPPER_BOUND_MINUTES = WEEKLY_WINDOW_MINUTES * 2

function isWeeklyWindowMinutes(windowMinutes: number): boolean {
  return windowMinutes >= WEEKLY_WINDOW_MINUTES && windowMinutes < WEEKLY_WINDOW_UPPER_BOUND_MINUTES
}

function isWeeklyBucket(bucket: RateLimitBucket): boolean {
  return isWeeklyWindowMinutes(bucket.windowMinutes) || isWeeklyQuotaLabel(bucket.name)
}

export function isWeeklyQuotaMetric(metric: {
  windowMinutes: number
  label: string
  rawLabel: string
}): boolean {
  return (
    isWeeklyWindowMinutes(metric.windowMinutes) ||
    isWeeklyQuotaLabel(metric.label) ||
    isWeeklyQuotaLabel(metric.rawLabel)
  )
}

/**
 * Weekly remaining percent for an account reading; null when the reading has no weekly window
 * or has not been fetched yet, which callers must treat as usable rather than exhausted.
 */
export function extractWeeklyRemainingPercent(limits: ProviderRateLimits): number | null {
  const reading = selectWeeklyWindow(limits)
  return reading ? remainingPercentFromUsed(reading.usedPercent) : null
}

function selectWeeklyWindow(limits: ProviderRateLimits) {
  if (limits.status === 'unavailable' || !hasUsageData(limits)) {
    return null
  }
  if (limits.provider === 'antigravity' && limits.buckets && limits.buckets.length > 0) {
    const gemini = limits.buckets.filter((bucket) => bucket.name.toLowerCase().includes('gemini'))
    const pool = gemini.length > 0 ? gemini : limits.buckets
    const weeklyBucket = pool.find(isWeeklyBucket)
    if (weeklyBucket) {
      return weeklyBucket
    }
  }
  const weeklySection = getUsageWindowSections(limits).find(
    (section) => section.kind === 'weekly' && section.window
  )
  return weeklySection?.window ?? null
}

export function classifyRemainingQuota(remainingPercent: number | null): WeeklyQuotaStatus {
  if (remainingPercent === null) {
    return 'normal'
  }
  if (remainingPercent <= 0) {
    return 'exhausted'
  }
  if (remainingPercent <= LOW_QUOTA_THRESHOLD_PERCENT) {
    return 'low'
  }
  return 'normal'
}

export function classifyWeeklyQuota(limits: ProviderRateLimits): AccountWeeklyQuotaStatus {
  const weeklyRemainingPercent = extractWeeklyRemainingPercent(limits)
  return {
    weeklyRemainingPercent,
    status: classifyRemainingQuota(weeklyRemainingPercent)
  }
}

const FIVE_HOUR_WINDOW_MINUTES = 300
const MONTHLY_WINDOW_MIN_MINUTES = WEEKLY_WINDOW_UPPER_BOUND_MINUTES * 2

function isFiveHourLabel(label: string): boolean {
  const lower = label.toLowerCase()
  return (
    lower.includes('5h') ||
    lower.includes('5-hour') ||
    lower.includes('five hour') ||
    label.includes('5小时')
  )
}

function isFiveHourBucket(bucket: RateLimitBucket): boolean {
  return bucket.windowMinutes === FIVE_HOUR_WINDOW_MINUTES || isFiveHourLabel(bucket.name)
}

function isShortDurationWindow(windowMinutes: number): boolean {
  return windowMinutes > 0 && windowMinutes < WEEKLY_WINDOW_MINUTES
}

function isMonthlyLabel(label: string): boolean {
  const lower = label.toLowerCase()
  return (
    lower.includes('monthly') ||
    lower.includes('30d') ||
    label.includes('每月') ||
    label.includes('月度')
  )
}

function isMonthlyBucket(bucket: RateLimitBucket): boolean {
  return (
    isMonthlyLabel(bucket.name) ||
    (bucket.windowMinutes >= MONTHLY_WINDOW_MIN_MINUTES &&
      !isWeeklyWindowMinutes(bucket.windowMinutes))
  )
}

function pooledBuckets(limits: ProviderRateLimits): readonly RateLimitBucket[] {
  const buckets = limits.buckets ?? []
  if (limits.provider !== 'antigravity') {
    return buckets
  }
  const gemini = buckets.filter((bucket) => bucket.name.toLowerCase().includes('gemini'))
  return gemini.length > 0 ? gemini : buckets
}

function remainingPercentFromUsed(usedPercent: number): number {
  return getDisplayedUsagePercentage(usedPercent, 'remaining')
}

/** Short-term (5h) remaining percent; null when the account has no short window. */
export function extractShortRemainingPercent(limits: ProviderRateLimits): number | null {
  const reading = selectShortWindow(limits)
  return reading ? remainingPercentFromUsed(reading.usedPercent) : null
}

function selectShortWindow(limits: ProviderRateLimits) {
  if (limits.status === 'unavailable' || !hasUsageData(limits)) {
    return null
  }
  const pool = pooledBuckets(limits)
  if (limits.provider === 'antigravity' && pool.length > 0) {
    const fiveHour =
      pool.find(isFiveHourBucket) ??
      pool.find((bucket) => isShortDurationWindow(bucket.windowMinutes))
    if (fiveHour) {
      return fiveHour
    }
  }
  if (limits.session) {
    return limits.session
  }
  const shortBucket =
    pool.find(isFiveHourBucket) ??
    pool.find((bucket) => isShortDurationWindow(bucket.windowMinutes))
  return shortBucket ?? null
}

/** Monthly remaining percent, used as the lower bar when an account has no weekly window. */
export function extractMonthlyRemainingPercent(limits: ProviderRateLimits): number | null {
  const reading = selectMonthlyWindow(limits)
  return reading ? remainingPercentFromUsed(reading.usedPercent) : null
}

function selectMonthlyWindow(limits: ProviderRateLimits) {
  if (limits.status === 'unavailable' || !hasUsageData(limits)) {
    return null
  }
  if (limits.provider === 'antigravity' && limits.buckets && limits.buckets.length > 0) {
    const monthlyBucket = pooledBuckets(limits).find(isMonthlyBucket)
    if (monthlyBucket) {
      return monthlyBucket
    }
  }
  const monthlySection = getUsageWindowSections(limits).find(
    (section) => (section.kind === 'monthly' || section.kind === 'plan') && section.window !== null
  )
  if (monthlySection?.window) {
    return monthlySection.window
  }
  const monthlyBucket = pooledBuckets(limits).find(isMonthlyBucket)
  return monthlyBucket ?? null
}

export type SidebarQuotaBarWindow = 'short' | 'weekly' | 'monthly'

export type SidebarQuotaBar = {
  window: SidebarQuotaBarWindow
  resetsAt?: number
  remainingPercent: number
  status: WeeklyQuotaStatus
}

export const EMPTY_SIDEBAR_QUOTA_BARS: readonly SidebarQuotaBar[] = Object.freeze([])

// Monthly limits substitute for a missing weekly window.
export function selectSidebarQuotaBars(limits: ProviderRateLimits): readonly SidebarQuotaBar[] {
  const bars: SidebarQuotaBar[] = []
  const add = (window: SidebarQuotaBarWindow, reading: ProviderRateLimits['session']) => {
    if (!reading) {
      return
    }
    const remainingPercent = remainingPercentFromUsed(reading.usedPercent)
    bars.push({
      window,
      remainingPercent,
      status: classifyRemainingQuota(remainingPercent),
      ...(reading.resetsAt != null ? { resetsAt: reading.resetsAt } : {})
    })
  }
  add('short', selectShortWindow(limits))
  const week = selectWeeklyWindow(limits)
  if (week) {
    add('weekly', week)
  } else {
    add('monthly', selectMonthlyWindow(limits))
  }
  return bars.length > 0 ? bars : EMPTY_SIDEBAR_QUOTA_BARS
}

/**
 * Pick the quota window displayed on the provider's ring:
 * - Active (in use): prefer 5h (short), falling back to weekly/monthly when 5h is unavailable.
 * - Idle (not in use): prefer 7d (weekly), falling back to monthly/short when weekly is unavailable.
 */
export function selectSidebarQuotaRingBar(
  bars: readonly SidebarQuotaBar[],
  isActive: boolean
): SidebarQuotaBar | null {
  if (bars.length === 0) {
    return null
  }
  const shortBar = bars.find((bar) => bar.window === 'short') ?? null
  const weeklyBar = bars.find((bar) => bar.window === 'weekly') ?? null
  const monthlyBar = bars.find((bar) => bar.window === 'monthly') ?? null
  if (isActive) {
    return shortBar ?? weeklyBar ?? monthlyBar ?? bars[0] ?? null
  }
  return weeklyBar ?? monthlyBar ?? shortBar ?? bars[0] ?? null
}

/**
 * Available accounts first: active pinned on top, known weekly remaining descending, accounts
 * without weekly data after them; weekly-exhausted accounts sink below, preserving input order.
 */
export function groupAccountsByWeeklyQuota(
  accounts: readonly ProviderQuotaAccountEntry[]
): SidebarAccountListGroups {
  const indexed = accounts.map((account, index) => ({
    account,
    index,
    weekly: classifyWeeklyQuota(account.rateLimits)
  }))
  const available = indexed
    .filter((item) => item.weekly.status !== 'exhausted')
    .sort((a, b) => {
      if (a.account.isActive !== b.account.isActive) {
        return a.account.isActive ? -1 : 1
      }
      const aPercent = a.weekly.weeklyRemainingPercent
      const bPercent = b.weekly.weeklyRemainingPercent
      if (aPercent === null && bPercent !== null) {
        return 1
      }
      if (aPercent !== null && bPercent === null) {
        return -1
      }
      if (aPercent !== null && bPercent !== null && aPercent !== bPercent) {
        return bPercent - aPercent
      }
      return a.index - b.index
    })
  const exhausted = indexed.filter((item) => item.weekly.status === 'exhausted')
  return {
    available: available.map(({ account, weekly }) => ({ account, weekly })),
    exhausted: exhausted.map(({ account, weekly }) => ({ account, weekly }))
  }
}

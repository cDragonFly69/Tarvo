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
  if (limits.status === 'unavailable' || !hasUsageData(limits)) {
    return null
  }
  if (limits.provider === 'antigravity' && limits.buckets && limits.buckets.length > 0) {
    const gemini = limits.buckets.filter((bucket) => bucket.name.toLowerCase().includes('gemini'))
    const pool = gemini.length > 0 ? gemini : limits.buckets
    const weeklyBucket = pool.find(isWeeklyBucket)
    if (weeklyBucket) {
      return getDisplayedUsagePercentage(weeklyBucket.usedPercent, 'remaining')
    }
  }
  const weeklySection = getUsageWindowSections(limits).find(
    (section) => section.kind === 'weekly' && section.window
  )
  return weeklySection?.window
    ? getDisplayedUsagePercentage(weeklySection.window.usedPercent, 'remaining')
    : null
}

export function classifyWeeklyQuota(limits: ProviderRateLimits): AccountWeeklyQuotaStatus {
  const weeklyRemainingPercent = extractWeeklyRemainingPercent(limits)
  if (weeklyRemainingPercent === null) {
    return { weeklyRemainingPercent: null, status: 'normal' }
  }
  if (weeklyRemainingPercent <= 0) {
    return { weeklyRemainingPercent, status: 'exhausted' }
  }
  if (weeklyRemainingPercent <= LOW_QUOTA_THRESHOLD_PERCENT) {
    return { weeklyRemainingPercent, status: 'low' }
  }
  return { weeklyRemainingPercent, status: 'normal' }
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

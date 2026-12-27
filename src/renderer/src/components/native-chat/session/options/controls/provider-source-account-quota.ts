import type { Translate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../../../shared/agent-accounts/host-system-default-usage'
import { clampUsedPercent } from '../../../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitState,
  RateLimitWindow
} from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { subscriptionAccountId } from '../../../../../../../shared/cc-switch/cc-switch-subscriptions'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { GlobalSettings } from '../../../../../../../shared/settings/global-settings-types'
import { isProviderAccountAuth } from './provider-auth-mode'
import {
  antigravityAccountIdFromProviderId,
  type ModelRouteClientApp
} from './use-antigravity-provider-sources'

const FIVE_HOUR_MINUTES = 300
const WEEKLY_MINUTES = 60 * 24 * 7

export type ProviderSourceQuotaItem = {
  label: string
  remainingPercent: number
}

export type ProviderSourceQuotaLine = readonly ProviderSourceQuotaItem[]

function remainingPercentOf(window: Pick<RateLimitWindow, 'usedPercent'>): number {
  return Math.max(0, Math.min(100, Math.round(100 - clampUsedPercent(window.usedPercent))))
}

function windowDurationLabel(windowMinutes: number, t: Translate): string {
  if (windowMinutes === FIVE_HOUR_MINUTES) {
    return t('modelRoute.quotaFiveHour', '5h')
  }
  if (windowMinutes === WEEKLY_MINUTES) {
    return t('modelRoute.quotaWeekly', 'Weekly')
  }
  if (windowMinutes >= 60 && windowMinutes % 60 === 0) {
    const hours = windowMinutes / 60
    if (hours >= 24 && hours % 24 === 0) {
      return `${hours / 24}d`
    }
    return `${hours}h`
  }
  return `${windowMinutes}m`
}

function shortAntigravityGroupLabel(rawGroup: string): string {
  const normalized = rawGroup.trim().toLowerCase()
  if (normalized === 'gemini models' || normalized === 'gemini') {
    return 'Gemini'
  }
  if (
    normalized === 'claude and gpt models' ||
    normalized === 'claude/gpt' ||
    normalized === 'claude / gpt'
  ) {
    return 'Claude/GPT'
  }
  return rawGroup.trim()
}

function formatAntigravityBucketLines(
  buckets: readonly RateLimitBucket[],
  t: Translate
): ProviderSourceQuotaLine[] {
  const grouped = new Map<string, ProviderSourceQuotaItem[]>()
  for (const bucket of buckets) {
    const [rawGroup, rawSuffix] = bucket.name.split('·').map((part) => part.trim())
    const groupLabel = shortAntigravityGroupLabel(rawGroup || bucket.name)
    const duration =
      rawSuffix?.toLowerCase() === 'weekly'
        ? t('modelRoute.quotaWeekly', 'Weekly')
        : rawSuffix?.toLowerCase() === '5h'
          ? t('modelRoute.quotaFiveHour', '5h')
          : windowDurationLabel(bucket.windowMinutes, t)
    const entry: ProviderSourceQuotaItem = {
      label: `${groupLabel} ${duration}`,
      remainingPercent: remainingPercentOf(bucket)
    }
    const existing = grouped.get(groupLabel)
    if (existing) {
      existing.push(entry)
    } else {
      grouped.set(groupLabel, [entry])
    }
  }
  return [...grouped.values()]
}

export function formatProviderRateLimitsQuotaLines(
  reading: ProviderRateLimits | null | undefined,
  t: Translate = translate
): ProviderSourceQuotaLine[] {
  // Keep cached windows visible through transient refresh errors (applyStalePolicy retains them).
  if (!reading || reading.status === 'unavailable') {
    return []
  }
  if (reading.provider === 'antigravity' && reading.buckets && reading.buckets.length > 0) {
    return formatAntigravityBucketLines(reading.buckets, t)
  }
  const items: ProviderSourceQuotaItem[] = []
  if (reading.session) {
    items.push({
      label: windowDurationLabel(reading.session.windowMinutes, t),
      remainingPercent: remainingPercentOf(reading.session)
    })
  }
  if (reading.weekly) {
    items.push({
      label: windowDurationLabel(reading.weekly.windowMinutes, t),
      remainingPercent: remainingPercentOf(reading.weekly)
    })
  }
  if (reading.monthly) {
    items.push({
      label: windowDurationLabel(reading.monthly.windowMinutes, t),
      remainingPercent: remainingPercentOf(reading.monthly)
    })
  }
  if (items.length === 0 && reading.buckets && reading.buckets.length > 0) {
    for (const bucket of reading.buckets) {
      items.push({
        label: bucket.name,
        remainingPercent: remainingPercentOf(bucket)
      })
    }
  }
  return items.length > 0 ? [items] : []
}

export type ProviderSourceQuotaNumber = {
  remainingPercent: number
  tone: 'healthy' | 'warning' | 'urgent'
  label: string
}

function quotaNumberTone(remainingPercent: number): 'healthy' | 'warning' | 'urgent' {
  if (remainingPercent <= 15) {
    return 'urgent'
  }
  if (remainingPercent <= 60) {
    return 'warning'
  }
  return 'healthy'
}

/** Compact numeric remaining percentages for the opened provider list (Gemini shows 5h & weekly only). */
export function formatProviderSourceQuotaNumbers(
  reading: ProviderRateLimits | null | undefined,
  t: Translate = translate
): ProviderSourceQuotaNumber[] {
  const lines = formatProviderRateLimitsQuotaLines(reading, t)
  if (lines.length === 0) {
    return []
  }
  if (reading?.provider === 'antigravity') {
    const geminiLine =
      lines.find((line) => line.some((item) => item.label.toLowerCase().includes('gemini'))) ??
      lines[0]!
    return geminiLine.slice(0, 2).map((item) => ({
      remainingPercent: item.remainingPercent,
      tone: quotaNumberTone(item.remainingPercent),
      label: item.label
    }))
  }
  return lines[0]!.slice(0, 2).map((item) => ({
    remainingPercent: item.remainingPercent,
    tone: quotaNumberTone(item.remainingPercent),
    label: item.label
  }))
}

export function isRateLimitRefreshFailedWithoutQuota(
  reading: ProviderRateLimits | null | undefined
): boolean {
  if (!reading) {
    return false
  }
  if (reading.status === 'unavailable') {
    return true
  }
  if (reading.status !== 'error') {
    return false
  }
  return (
    !reading.session &&
    !reading.weekly &&
    !reading.monthly &&
    !reading.extraUsage &&
    !(reading.buckets && reading.buckets.length > 0)
  )
}

export function resolveProviderSourceRateLimits(args: {
  app: ModelRouteClientApp
  provider?: CcSwitchProvider
  rateLimits: RateLimitState | null | undefined
  settings?: Pick<
    GlobalSettings,
    'activeClaudeManagedAccountId' | 'activeCodexManagedAccountId'
  > | null
}): ProviderRateLimits | null {
  const { app, provider, rateLimits, settings } = args
  if (!rateLimits) {
    return null
  }
  // API-key providers do not carry subscription quota windows; account logins do.
  if (provider && !isProviderAccountAuth(provider)) {
    return null
  }
  if (app === 'dsh') {
    return null
  }
  if (app === 'grok') {
    return rateLimits.grok ?? null
  }
  if (app === 'antigravity') {
    if (!provider) {
      return rateLimits.antigravity ?? null
    }
    const accountId = antigravityAccountIdFromProviderId(provider.id)
    if (!accountId) {
      return provider.current ? (rateLimits.antigravity ?? null) : null
    }
    const active = rateLimits.antigravity
    const provenance = active?.usageMetadata?.authProvenance
    if (provenance === `antigravity:${accountId}`) {
      return active ?? null
    }
    const saved = rateLimits.inactiveAntigravityAccounts?.find(
      (entry) => entry.accountId === accountId
    )
    if (saved) {
      return saved.rateLimits
    }
    return provider.current && !provenance ? (active ?? null) : null
  }
  const activeReading = app === 'claude' ? rateLimits.claude : rateLimits.codex
  if (!provider) {
    return activeReading
  }
  const accountId = subscriptionAccountId(provider.id)
  const activeAccountId =
    app === 'claude'
      ? (settings?.activeClaudeManagedAccountId ?? null)
      : (settings?.activeCodexManagedAccountId ?? null)
  const readingAccountId = activeReading?.usageMetadata?.readingAccount?.accountId
  if (!accountId) {
    return provider.current ? activeReading : null
  }
  const inactiveList =
    app === 'claude' ? rateLimits.inactiveClaudeAccounts : rateLimits.inactiveCodexAccounts
  const lookupAccountId = accountId === 'system' ? HOST_SYSTEM_DEFAULT_USAGE_IDS[app] : accountId
  if (readingAccountId === lookupAccountId) {
    return activeReading
  }
  // Selection and usage updates can arrive in either order. A keyed row wins over stale current flags.
  const saved = inactiveList.find((entry) => entry.accountId === lookupAccountId)
  if (saved) {
    return saved.rateLimits
  }
  const selected =
    provider.current ||
    (accountId === 'system' && activeAccountId === null) ||
    accountId === activeAccountId
  return !readingAccountId && selected ? activeReading : null
}

import type { Translate } from '@/i18n/use-translate'
import { getDisplayedUsagePercentage } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  getUsageWindowSections,
  hasUsageData,
  WEEKLY_WINDOW_MINUTES,
  type UsageWindowSection
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'
import { formatWindowLabel } from './rate-limit-window-localized-label'
import {
  getUsageHealthTone,
  USAGE_URGENT_PERCENT,
  USAGE_WARNING_PERCENT,
  type UsageHealthTone
} from './usage-health-tone'

export type QuotaCardMetric = {
  key: string
  label: string
  rawLabel: string
  remainingPercent: number
  usedPercent: number
  tone: UsageHealthTone
  resetsAt: number | null
  windowMinutes: number
}

export type QuotaCardGroup = {
  id: string
  title: string | null
  metrics: QuotaCardMetric[]
}

export type QuotaGroupSummary = {
  id: string
  shortLabel: string
  fullLabel: string
  remainingPercent: number
  tone: UsageHealthTone
  resetsAt: number | null
}

export type AccountIdentityPresentation = {
  label: string
  initial: string
  avatarClass: string
}

const AVATAR_PALETTES = [
  'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 ring-1 ring-inset ring-indigo-500/25',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25',
  'bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-500/25',
  'bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-inset ring-violet-500/25',
  'bg-teal-500/15 text-teal-700 dark:text-teal-300 ring-1 ring-inset ring-teal-500/25',
  'bg-orange-500/15 text-orange-700 dark:text-orange-300 ring-1 ring-inset ring-orange-500/25'
] as const

function hashString(value: string): number {
  let hash = 0
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

export function formatAccountIdentity(
  account: Pick<ProviderQuotaAccountEntry, 'id' | 'label'>,
  fallbackLabel: string
): AccountIdentityPresentation {
  const label = account.label.trim() || fallbackLabel
  const firstChar = label.match(/[\p{L}\p{N}]/u)?.[0] ?? label.slice(0, 1) ?? '?'
  const initial = firstChar.toUpperCase()
  const paletteIndex = hashString(account.id || label) % AVATAR_PALETTES.length
  return {
    label,
    initial,
    avatarClass: AVATAR_PALETTES[paletteIndex]!
  }
}

function normalizeModelGroupName(rawGroup: string): string {
  const trimmed = rawGroup.trim()
  if (/^gemini\s+models$/i.test(trimmed)) {
    return 'Gemini'
  }
  if (/^claude\s+and\s+gpt\s+models$/i.test(trimmed)) {
    return 'Claude / GPT'
  }
  return trimmed.replace(/\s+models$/i, '')
}

function resolveBucketWindowLabel(
  rawSuffix: string,
  window: RateLimitWindow,
  t: Translate
): string {
  const lower = rawSuffix.toLowerCase()
  if (lower.includes('five hour') || lower.includes('5h') || lower.includes('5-hour')) {
    return t('modelRoute.quotaFiveHour', '5h')
  }
  if (lower.includes('weekly') || lower.includes('7d')) {
    return t('modelRoute.quotaWeekly', 'Weekly')
  }
  if (window.windowMinutes > 0 && window.windowMinutes < WEEKLY_WINDOW_MINUTES) {
    return formatWindowLabel(window.windowMinutes)
  }
  if (window.windowMinutes >= WEEKLY_WINDOW_MINUTES) {
    return t('modelRoute.quotaWeekly', 'Weekly')
  }
  return rawSuffix.trim() || formatWindowLabel(window.windowMinutes)
}

function parseBucketName(
  name: string,
  window: RateLimitWindow,
  t: Translate
): { group: string | null; label: string } {
  const separator = name.includes('·') ? '·' : name.includes(' - ') ? ' - ' : null
  if (!separator) {
    return { group: null, label: name.trim() }
  }
  const index = name.indexOf(separator)
  const rawGroup = name.slice(0, index).trim()
  const rawSuffix = name.slice(index + separator.length).trim()
  if (!rawGroup) {
    return { group: null, label: name.trim() }
  }
  return {
    group: normalizeModelGroupName(rawGroup),
    label: resolveBucketWindowLabel(rawSuffix, window, t)
  }
}

function sectionMetricLabel(section: UsageWindowSection, t: Translate): string {
  switch (section.kind) {
    case 'session':
      if (section.window && section.window.windowMinutes === 300) {
        return t('modelRoute.quotaFiveHour', '5h')
      }
      return section.window && section.window.windowMinutes > 0
        ? formatWindowLabel(section.window.windowMinutes)
        : t('auto.components.status.bar.tooltip.94038ad2fa', 'Session')
    case 'weekly':
      return t('modelRoute.quotaWeekly', 'Weekly')
    case 'fableWeekly':
      return t('auto.components.status.bar.tooltip.fableWeekly', 'Fable weekly')
    case 'monthly':
      return t('auto.components.status.bar.tooltip.monthly', 'Monthly')
    case 'plan':
      return t('auto.components.status.bar.tooltip.plan', 'Plan')
    case 'mcp':
      return 'MCP'
    case 'bucket':
      return section.name
  }
}

export function buildQuotaCardGroups(limits: ProviderRateLimits, t: Translate): QuotaCardGroup[] {
  const sections = getUsageWindowSections(limits)
  const groups: QuotaCardGroup[] = []
  const byTitle = new Map<string, QuotaCardGroup>()

  for (const section of sections) {
    if (!section.window) {
      continue
    }
    const window = section.window
    const remainingPercent = getDisplayedUsagePercentage(window.usedPercent, 'remaining')
    const tone = getUsageHealthTone(window.usedPercent)
    let groupTitle: string | null = null
    let label: string
    let rawLabel: string

    if (section.kind === 'bucket') {
      const parsed = parseBucketName(section.name, window, t)
      groupTitle = parsed.group
      label = parsed.label
      rawLabel = section.name
    } else {
      label = sectionMetricLabel(section, t)
      rawLabel = label
    }

    const metric: QuotaCardMetric = {
      key: `${groupTitle ?? 'default'}:${label}:${window.windowMinutes}`,
      label,
      rawLabel,
      remainingPercent,
      usedPercent: window.usedPercent,
      tone,
      resetsAt: window.resetsAt,
      windowMinutes: window.windowMinutes
    }

    const groupKey = groupTitle ?? '__default__'
    let group = byTitle.get(groupKey)
    if (!group) {
      group = { id: groupKey, title: groupTitle, metrics: [] }
      byTitle.set(groupKey, group)
      groups.push(group)
    }
    group.metrics.push(metric)
  }

  return groups
}

function shortGroupName(title: string): string {
  if (/^claude\s*\/\s*gpt$/i.test(title)) {
    return 'Claude'
  }
  return title
}

/**
 * Compact per-model-group summaries for Scheme B inactive account rows:
 * picks the tightest (lowest remaining %) window per model family so Gemini and Claude
 * stay clearly separated on their own lines without wrapping into tall chips.
 */
export function buildAccountGroupSummaries(
  limits: ProviderRateLimits,
  t: Translate
): QuotaGroupSummary[] {
  const groups = buildQuotaCardGroups(limits, t)
  const summaries: QuotaGroupSummary[] = []

  for (const group of groups) {
    if (!group.title) {
      for (const metric of group.metrics) {
        summaries.push({
          id: metric.key,
          shortLabel: metric.label,
          fullLabel: metric.rawLabel,
          remainingPercent: metric.remainingPercent,
          tone: metric.tone,
          resetsAt: metric.resetsAt
        })
      }
      continue
    }

    let tightest = group.metrics[0]
    if (!tightest) {
      continue
    }
    for (const metric of group.metrics.slice(1)) {
      if (
        metric.remainingPercent < tightest.remainingPercent ||
        (metric.remainingPercent === tightest.remainingPercent &&
          metric.resetsAt != null &&
          (tightest.resetsAt == null || metric.resetsAt < tightest.resetsAt))
      ) {
        tightest = metric
      }
    }

    summaries.push({
      id: group.id,
      shortLabel: shortGroupName(group.title),
      fullLabel: `${group.title} · ${tightest.label}`,
      remainingPercent: tightest.remainingPercent,
      tone: tightest.tone,
      resetsAt: tightest.resetsAt
    })
  }

  return summaries
}

export function maxAccountUsedPercent(limits: ProviderRateLimits): number | null {
  if (!hasUsageData(limits)) {
    return null
  }
  let maxUsed: number | null = null
  for (const section of getUsageWindowSections(limits)) {
    if (!section.window) {
      continue
    }
    maxUsed =
      maxUsed === null ? section.window.usedPercent : Math.max(maxUsed, section.window.usedPercent)
  }
  return maxUsed
}

/**
 * When the active account hits the urgent threshold (<=10% left), recommend the switchable
 * alternate account with the most headroom (>20% left across all windows).
 */
export function selectRecommendedSwitchAccountId(
  accounts: readonly ProviderQuotaAccountEntry[]
): string | null {
  const active = accounts.find((account) => account.isActive)
  if (!active) {
    return null
  }
  const activeMaxUsed = maxAccountUsedPercent(active.rateLimits)
  if (activeMaxUsed === null || activeMaxUsed < USAGE_URGENT_PERCENT) {
    return null
  }
  let bestId: string | null = null
  let bestMaxUsed = Number.POSITIVE_INFINITY
  for (const account of accounts) {
    if (account.isActive || !account.canSwitch) {
      continue
    }
    const maxUsed = maxAccountUsedPercent(account.rateLimits)
    if (maxUsed !== null && maxUsed < USAGE_WARNING_PERCENT && maxUsed < bestMaxUsed) {
      bestMaxUsed = maxUsed
      bestId = account.id
    }
  }
  return bestId
}

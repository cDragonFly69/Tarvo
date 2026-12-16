import type { Translate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import {
  interpolateQuotaColor,
  resolveQuotaVisualTier,
  type QuotaVisualTier
} from '@/components/status-bar/usage/quota-visual-spec'
import { clampUsedPercent } from '../../../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitWindow
} from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { ProviderSourceQuotaLine } from './provider-source-account-quota'
import {
  describeProviderSourceFailure,
  type ProviderSourceFailureSummary
} from './provider-source-failure-reason'

export { describeProviderSourceFailure, type ProviderSourceFailureSummary }

export type ProviderTierVariant = 'ultra' | 'pro' | 'plus' | 'team' | 'free'

export type ProviderTierBadge = {
  label: string
  variant: ProviderTierVariant
}

export {
  buildProviderSourceModelWindowGroups,
  buildProviderSourceWindowRings,
  type ProviderSourceModelWindowGroup,
  type ProviderSourceQuotaDisplayMode
} from './provider-source-quota-views'

export type ProviderSourceQuotaRing = {
  tag: string
  label: string
  remainingPercent: number
  tier: QuotaVisualTier
  color: string
  isCriticalDashed: boolean
}

export type ProviderSourceSortMetrics = {
  hasQuota: boolean
  primary5h: number
  secondary: number
  isFailed: boolean
}

const FIVE_HOUR_MINUTES = 300

function remainingPercentOf(window: Pick<RateLimitWindow, 'usedPercent'>): number {
  return Math.max(0, Math.min(100, Math.round(100 - clampUsedPercent(window.usedPercent))))
}

function makeRing(tag: string, label: string, remainingPercent: number): ProviderSourceQuotaRing {
  const tier = resolveQuotaVisualTier(remainingPercent, false)
  return {
    tag,
    label,
    remainingPercent,
    tier,
    color: interpolateQuotaColor(remainingPercent),
    isCriticalDashed: tier === 'critical-dashed'
  }
}

export function resolveProviderTierBadge(
  planType: string | null | undefined
): ProviderTierBadge | null {
  const raw = planType?.trim()
  if (!raw) {
    return null
  }
  const normalized = raw.toLowerCase().replace(/[\s_-]+/g, ' ')
  if (normalized.includes('ultra')) {
    return { label: 'ULTRA', variant: 'ultra' }
  }
  if (normalized.includes('20x')) {
    return { label: 'MAX 20×', variant: 'ultra' }
  }
  if (normalized.includes('5x')) {
    return { label: 'MAX 5×', variant: 'ultra' }
  }
  if (normalized === 'max' || normalized.startsWith('max ') || normalized.includes(' max')) {
    return { label: 'MAX', variant: 'ultra' }
  }
  if (normalized.includes('enterprise')) {
    return { label: 'ENT', variant: 'team' }
  }
  if (normalized.includes('team')) {
    return { label: 'TEAM', variant: 'team' }
  }
  if (normalized.includes('pro')) {
    return { label: 'PRO', variant: 'pro' }
  }
  if (normalized.includes('plus')) {
    return { label: 'PLUS', variant: 'plus' }
  }
  if (normalized.includes('free')) {
    return { label: 'FREE', variant: 'free' }
  }
  return { label: raw.toUpperCase().slice(0, 10), variant: 'pro' }
}

function pickAntigravityGroup5h(
  buckets: readonly RateLimitBucket[],
  matcher: (lowerName: string) => boolean
): RateLimitBucket | undefined {
  const groupBuckets = buckets.filter((bucket) => matcher(bucket.name.toLowerCase()))
  if (groupBuckets.length === 0) {
    return undefined
  }
  return (
    groupBuckets.find(
      (bucket) =>
        bucket.windowMinutes === FIVE_HOUR_MINUTES || bucket.name.toLowerCase().includes('5h')
    ) ?? groupBuckets[0]
  )
}

export function buildProviderSourceQuotaRings(
  reading: ProviderRateLimits | null | undefined,
  quotaLines?: readonly ProviderSourceQuotaLine[],
  t: Translate = translate
): ProviderSourceQuotaRing[] {
  if (reading && reading.status !== 'unavailable') {
    if (reading.provider === 'antigravity' && reading.buckets && reading.buckets.length > 0) {
      const rings: ProviderSourceQuotaRing[] = []
      const gemini = pickAntigravityGroup5h(reading.buckets, (name) => name.includes('gemini'))
      const claude = pickAntigravityGroup5h(
        reading.buckets,
        (name) => name.includes('claude') || name.includes('gpt')
      )
      if (gemini) {
        rings.push(makeRing('Gemini', gemini.name, remainingPercentOf(gemini)))
      }
      if (claude) {
        rings.push(makeRing('Claude', claude.name, remainingPercentOf(claude)))
      }
      if (rings.length > 0) {
        return rings
      }
    }
    const rings: ProviderSourceQuotaRing[] = []
    if (reading.session) {
      rings.push(
        makeRing(
          t('modelRoute.quotaFiveHour', '5h'),
          t('modelRoute.quotaFiveHour', '5h'),
          remainingPercentOf(reading.session)
        )
      )
    }
    if (reading.weekly) {
      rings.push(
        makeRing(
          t('modelRoute.quotaWeeklyShort', 'Wk'),
          t('modelRoute.quotaWeekly', 'Weekly'),
          remainingPercentOf(reading.weekly)
        )
      )
    }
    if (rings.length > 0) {
      return rings
    }
  }
  if (quotaLines && quotaLines.length > 0) {
    return quotaLines
      .flat()
      .slice(0, 2)
      .map((item) =>
        makeRing(item.label.split(' ')[0] ?? item.label, item.label, item.remainingPercent)
      )
  }
  return []
}

export function formatProviderSourceResetSubtitle(
  reading: ProviderRateLimits | null | undefined,
  rings: readonly ProviderSourceQuotaRing[],
  t: Translate = translate
): string | null {
  if (!reading || reading.status === 'unavailable') {
    return null
  }
  const primaryWindow =
    reading.provider === 'antigravity' && reading.buckets && reading.buckets.length > 0
      ? (pickAntigravityGroup5h(reading.buckets, (name) => name.includes('gemini')) ??
        reading.buckets[0])
      : (reading.session ?? reading.weekly)
  const desc = primaryWindow?.resetDescription?.trim()
  if (!desc) {
    return null
  }
  const primary = rings[0]
  if (primary && primary.remainingPercent <= 0) {
    return t('modelRoute.quotaDepletedReset', '{{tag}} 5h 已耗尽 · {{reset}}', {
      tag: primary.tag,
      reset: desc
    })
  }
  return t('modelRoute.quotaResetHint', '5h 重置 {{reset}}', { reset: desc })
}

export function partitionAndSortProviderSources<T extends CcSwitchProvider>(
  providers: readonly T[],
  options: {
    currentId?: string | null
    rateLimitsFor?: (provider: T) => ProviderRateLimits | null
    quotaLinesFor?: (provider: T) => readonly ProviderSourceQuotaLine[]
    t?: Translate
  }
): { healthy: T[]; failed: T[] } {
  const { currentId, rateLimitsFor, quotaLinesFor, t = translate } = options
  const healthy: { provider: T; index: number; metrics: ProviderSourceSortMetrics }[] = []
  const failed: { provider: T; index: number }[] = []

  providers.forEach((provider, index) => {
    const reading = rateLimitsFor ? rateLimitsFor(provider) : null
    const lines = quotaLinesFor ? quotaLinesFor(provider) : undefined
    const failure = describeProviderSourceFailure(reading, provider.unavailableReason, t)
    if (failure) {
      failed.push({ provider, index })
      return
    }
    const rings = buildProviderSourceQuotaRings(reading, lines, t)
    healthy.push({
      provider,
      index,
      metrics: {
        hasQuota: rings.length > 0,
        primary5h: rings[0]?.remainingPercent ?? -1,
        secondary: rings[1]?.remainingPercent ?? -1,
        isFailed: false
      }
    })
  })

  healthy.sort((a, b) => {
    const aCurrent = currentId != null && a.provider.id === currentId
    const bCurrent = currentId != null && b.provider.id === currentId
    if (aCurrent !== bCurrent) {
      return aCurrent ? -1 : 1
    }
    if (a.metrics.hasQuota !== b.metrics.hasQuota) {
      return a.metrics.hasQuota ? -1 : 1
    }
    if (b.metrics.primary5h !== a.metrics.primary5h) {
      return b.metrics.primary5h - a.metrics.primary5h
    }
    if (b.metrics.secondary !== a.metrics.secondary) {
      return b.metrics.secondary - a.metrics.secondary
    }
    return a.index - b.index
  })

  return {
    healthy: healthy.map((entry) => entry.provider),
    failed: failed.map((entry) => entry.provider)
  }
}

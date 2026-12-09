import type { Translate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import {
  interpolateQuotaColor,
  resolveQuotaVisualTier
} from '@/components/status-bar/usage/quota-visual-spec'
import { clampUsedPercent } from '../../../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitWindow
} from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderSourceQuotaLine } from './provider-source-account-quota'
import {
  buildProviderSourceQuotaRings,
  type ProviderSourceQuotaRing
} from './provider-source-account-presentation'

export type ProviderSourceQuotaDisplayMode = 'windows' | 'models'
export type AntigravityQuotaFamily = 'gemini' | 'claude'

/** Infer which Antigravity quota pool applies to a given model id (Claude/GPT vs Gemini). */
export function resolveAntigravityQuotaFamily(modelId: string | undefined): AntigravityQuotaFamily {
  if (!modelId) {
    return 'gemini'
  }
  const lower = modelId.trim().toLowerCase()
  if (lower.includes('claude') || lower.includes('gpt') || /(?:^|\/)o[134](?:-|$)/.test(lower)) {
    return 'claude'
  }
  return 'gemini'
}

export function hasMultipleAntigravityQuotaPools(
  reading: ProviderRateLimits | null | undefined
): boolean {
  if (!reading || reading.provider !== 'antigravity' || !reading.buckets?.length) {
    return false
  }
  const hasGemini = reading.buckets.some((bucket) => bucket.name.toLowerCase().includes('gemini'))
  const hasClaude = reading.buckets.some((bucket) => {
    const lower = bucket.name.toLowerCase()
    return lower.includes('claude') || lower.includes('gpt')
  })
  return hasGemini && hasClaude
}

export type ProviderSourceModelWindowGroup = {
  group: string | null
  fiveHour?: ProviderSourceQuotaRing
  weekly?: ProviderSourceQuotaRing
}

const FIVE_HOUR_MINUTES = 300
const WEEKLY_MINUTES = 60 * 24 * 7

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

function pickAntigravityGroupWeekly(
  buckets: readonly RateLimitBucket[],
  matcher: (lowerName: string) => boolean
): RateLimitBucket | undefined {
  const groupBuckets = buckets.filter((bucket) => matcher(bucket.name.toLowerCase()))
  return groupBuckets.find(
    (bucket) =>
      bucket.windowMinutes >= WEEKLY_MINUTES ||
      bucket.name.toLowerCase().includes('weekly') ||
      bucket.name.toLowerCase().includes('7d')
  )
}

/** Build 5h + 7d dual rings for the active pool (model-matched pool on Antigravity; session/weekly on Codex & Claude). */
export function buildProviderSourceWindowRings(
  reading: ProviderRateLimits | null | undefined,
  quotaLines?: readonly ProviderSourceQuotaLine[],
  t: Translate = translate,
  preferredFamily: AntigravityQuotaFamily = 'gemini'
): ProviderSourceQuotaRing[] {
  if (reading && reading.status !== 'unavailable') {
    if (reading.provider === 'antigravity' && reading.buckets && reading.buckets.length > 0) {
      const wantsClaude = preferredFamily === 'claude'
      const matchesPreferred = (name: string) =>
        wantsClaude ? name.includes('claude') || name.includes('gpt') : name.includes('gemini')
      const hasPreferred = reading.buckets.some((bucket) =>
        matchesPreferred(bucket.name.toLowerCase())
      )
      const matcher = hasPreferred ? matchesPreferred : () => true
      const fiveHour = pickAntigravityGroup5h(reading.buckets, matcher)
      const weekly = pickAntigravityGroupWeekly(reading.buckets, matcher)
      const rings: ProviderSourceQuotaRing[] = []
      if (fiveHour) {
        rings.push(makeRing('5h', fiveHour.name, remainingPercentOf(fiveHour)))
      }
      if (weekly && weekly !== fiveHour) {
        rings.push(makeRing('7d', weekly.name, remainingPercentOf(weekly)))
      }
      if (rings.length > 0) {
        return rings
      }
    }
    const rings: ProviderSourceQuotaRing[] = []
    if (reading.session) {
      rings.push(
        makeRing('5h', t('modelRoute.quotaFiveHour', '5h'), remainingPercentOf(reading.session))
      )
    }
    if (reading.weekly) {
      rings.push(
        makeRing('7d', t('modelRoute.quotaWeekly', 'Weekly'), remainingPercentOf(reading.weekly))
      )
    }
    if (rings.length > 0) {
      return rings
    }
  }
  return buildProviderSourceQuotaRings(reading, quotaLines, t)
}

/** Build per-model-family 5h + 7d window pairs (Gemini & Claude on Antigravity; single pool otherwise). */
export function buildProviderSourceModelWindowGroups(
  reading: ProviderRateLimits | null | undefined,
  quotaLines?: readonly ProviderSourceQuotaLine[],
  t: Translate = translate
): ProviderSourceModelWindowGroup[] {
  if (reading && reading.status !== 'unavailable') {
    if (reading.provider === 'antigravity' && reading.buckets && reading.buckets.length > 0) {
      const groups: ProviderSourceModelWindowGroup[] = []
      const specs: readonly { group: string; match: (name: string) => boolean }[] = [
        {
          group: t('modelRoute.quotaFamilyGemini', 'Gemini'),
          match: (name) => name.includes('gemini')
        },
        {
          group: t('modelRoute.quotaFamilyClaude', 'Claude'),
          match: (name) => name.includes('claude') || name.includes('gpt')
        }
      ]
      for (const spec of specs) {
        const h5 = pickAntigravityGroup5h(reading.buckets, spec.match)
        const d7 = pickAntigravityGroupWeekly(reading.buckets, spec.match)
        if (h5 || d7) {
          groups.push({
            group: spec.group,
            ...(h5 ? { fiveHour: makeRing('5h', h5.name, remainingPercentOf(h5)) } : {}),
            ...(d7 && d7 !== h5 ? { weekly: makeRing('7d', d7.name, remainingPercentOf(d7)) } : {})
          })
        }
      }
      if (groups.length > 0) {
        return groups
      }
    }
    if (reading.session || reading.weekly) {
      return [
        {
          group: null,
          ...(reading.session
            ? {
                fiveHour: makeRing(
                  '5h',
                  t('modelRoute.quotaFiveHour', '5h'),
                  remainingPercentOf(reading.session)
                )
              }
            : {}),
          ...(reading.weekly
            ? {
                weekly: makeRing(
                  '7d',
                  t('modelRoute.quotaWeekly', 'Weekly'),
                  remainingPercentOf(reading.weekly)
                )
              }
            : {})
        }
      ]
    }
  }
  const fallback = buildProviderSourceWindowRings(reading, quotaLines, t)
  if (fallback.length === 0) {
    return []
  }
  return [
    {
      group: null,
      fiveHour: fallback[0],
      ...(fallback[1] ? { weekly: fallback[1] } : {})
    }
  ]
}

import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { clampUsedPercent } from '../../../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitWindow
} from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  formatProviderRateLimitsQuotaLines,
  isRateLimitRefreshFailedWithoutQuota
} from './provider-source-account-quota'
import { resolveAntigravityQuotaFamily } from './provider-source-quota-views'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

const FIVE_HOUR_MINUTES = 300
const WEEKLY_MINUTES = 60 * 24 * 7

export type ProviderFieldQuotaTone =
  | 'healthy'
  | 'warning'
  | 'critical'
  | 'depleted'
  | 'failed'
  | 'neutral'

export type ProviderFieldQuotaSummary = {
  tone: ProviderFieldQuotaTone
  headerBadge: string
  progressPercent: number | null
  primaryDuration?: string
  secondaryDuration?: string
  secondaryPercent?: number
  poolLabel?: string
  leftLabel: string
  rightLabel?: string
  tooltipLines: readonly string[]
}

type WindowCandidate = {
  groupLabel?: string
  shortGroupLabel?: string
  durationLabel: string
  remainingPercent: number
  window: RateLimitWindow
}

function remainingOf(window: Pick<RateLimitWindow, 'usedPercent'>): number {
  return Math.max(0, Math.min(100, Math.round(100 - clampUsedPercent(window.usedPercent))))
}

function toneForPercent(percent: number): 'healthy' | 'warning' | 'critical' | 'depleted' {
  if (percent <= 0) {
    return 'depleted'
  }
  if (percent <= 15) {
    return 'critical'
  }
  if (percent <= 60) {
    return 'warning'
  }
  return 'healthy'
}

function compactDurationLabel(windowMinutes: number): string {
  if (windowMinutes === FIVE_HOUR_MINUTES) {
    return '5h'
  }
  if (windowMinutes === WEEKLY_MINUTES) {
    return '7d'
  }
  if (windowMinutes >= 60 && windowMinutes % 60 === 0) {
    const hours = windowMinutes / 60
    return hours >= 24 && hours % 24 === 0 ? `${hours / 24}d` : `${hours}h`
  }
  return `${windowMinutes}min`
}

export function formatQuotaResetCountdown(
  resetsAt: number | null | undefined,
  now: number,
  t: Translate = translate
): string | undefined {
  if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt) || resetsAt <= now) {
    return undefined
  }
  const diffMinutes = Math.max(1, Math.ceil((resetsAt - now) / 60_000))
  let duration: string
  if (diffMinutes >= 24 * 60) {
    const days = Math.floor(diffMinutes / (24 * 60))
    const hours = Math.floor((diffMinutes % (24 * 60)) / 60)
    duration = hours > 0 ? `${days}d${hours}h` : `${days}d`
  } else if (diffMinutes >= 60) {
    const hours = Math.floor(diffMinutes / 60)
    const mins = diffMinutes % 60
    duration = mins > 0 ? `${hours}h${mins}min` : `${hours}h`
  } else {
    duration = `${diffMinutes}min`
  }
  return t('modelRoute.quotaResetsIn', 'resets {{duration}}', { duration })
}

function parseAntigravityCandidates(buckets: readonly RateLimitBucket[]): WindowCandidate[] {
  return buckets.map((bucket) => {
    const [rawGroup, rawSuffix] = bucket.name.split('·').map((part) => part.trim())
    const normalized = (rawGroup || bucket.name).toLowerCase()
    const isGemini = normalized === 'gemini models' || normalized === 'gemini'
    const isClaudeGpt =
      normalized === 'claude and gpt models' ||
      normalized === 'claude/gpt' ||
      normalized === 'claude / gpt'
    const groupLabel = isGemini ? 'Gemini' : isClaudeGpt ? 'Claude/GPT' : rawGroup || bucket.name
    const shortGroupLabel = isGemini ? 'Gemini' : isClaudeGpt ? 'Claude' : groupLabel
    const durationLabel =
      rawSuffix?.toLowerCase() === 'weekly'
        ? '7d'
        : rawSuffix?.toLowerCase() === '5h'
          ? '5h'
          : compactDurationLabel(bucket.windowMinutes)
    return {
      groupLabel,
      shortGroupLabel,
      durationLabel,
      remainingPercent: remainingOf(bucket),
      window: bucket
    }
  })
}

function headerBadgeFor(
  percent: number,
  tone: 'healthy' | 'warning' | 'critical' | 'depleted',
  t: Translate
): string {
  if (tone === 'critical' || tone === 'depleted') {
    return t('modelRoute.quotaLowShort', '{{percent}}% left', { percent })
  }
  return t('modelRoute.quotaRemainingShort', '{{percent}}% left', { percent })
}

export function buildProviderFieldQuotaSummary(args: {
  app: ModelRouteClientApp
  provider?: CcSwitchProvider
  nativeAccount?: CcSwitchNativeAccount
  reading: ProviderRateLimits | null | undefined
  currentModel?: string
  now?: number
  t?: Translate
}): ProviderFieldQuotaSummary | null {
  const { provider, nativeAccount, reading, currentModel, now = Date.now(), t = translate } = args

  const isApiRoute =
    (provider !== undefined && !provider.subscription && provider.authentication === 'api') ||
    (provider === undefined && nativeAccount?.kind === 'api-key')
  if (isApiRoute) {
    return {
      tone: 'neutral',
      headerBadge: t('modelRoute.quotaApiBadge', 'API key'),
      progressPercent: null,
      leftLabel: t('modelRoute.apiKeyAccount', 'API key configuration'),
      rightLabel: t('modelRoute.quotaNoWindowCap', 'No window cap'),
      tooltipLines: [
        t('modelRoute.quotaApiTooltip', 'Direct API key route — no subscription window cap.')
      ]
    }
  }

  if (!provider && nativeAccount?.kind === 'signed-out') {
    const label = t('modelRoute.signedOutAccount', 'Not signed in')
    return {
      tone: 'warning',
      headerBadge: label,
      progressPercent: null,
      leftLabel: label,
      tooltipLines: [label]
    }
  }

  if (isRateLimitRefreshFailedWithoutQuota(reading)) {
    const label = t('modelRoute.providerRefreshFailed', 'Refresh failed')
    return {
      tone: 'failed',
      headerBadge: '--',
      progressPercent: null,
      leftLabel: '5h --',
      rightLabel: '7d --',
      tooltipLines: [reading?.error || label]
    }
  }

  if (!reading || reading.status === 'unavailable') {
    return null
  }

  const tooltipLines = formatProviderRateLimitsQuotaLines(reading, t).map((line) =>
    line.map((item) => `${item.label} ${item.remainingPercent}%`).join(' · ')
  )

  if (reading.provider === 'antigravity' && reading.buckets && reading.buckets.length > 0) {
    const candidates = parseAntigravityCandidates(reading.buckets)
    const preferredFamily = resolveAntigravityQuotaFamily(currentModel)
    const targetGroupLabel = preferredFamily === 'claude' ? 'Claude/GPT' : 'Gemini'
    const matchedGroup = candidates.filter((item) => item.groupLabel === targetGroupLabel)
    const activeGroup = matchedGroup.length > 0 ? matchedGroup : candidates
    const distinctGroups = new Set(candidates.map((item) => item.groupLabel).filter(Boolean))
    const poolLabel =
      distinctGroups.size > 1 ? (activeGroup[0]?.shortGroupLabel ?? targetGroupLabel) : undefined
    const primary =
      activeGroup.find((item) => item.window.windowMinutes <= FIVE_HOUR_MINUTES) ?? activeGroup[0]
    if (!primary) {
      return null
    }
    const secondary =
      activeGroup.find((item) => item !== primary && item.window.windowMinutes >= WEEKLY_MINUTES) ??
      activeGroup.find((item) => item !== primary)

    const tone = toneForPercent(primary.remainingPercent)
    const resetText = formatQuotaResetCountdown(primary.window.resetsAt, now, t)
    const rightLabel = secondary
      ? `${secondary.durationLabel} ${secondary.remainingPercent}%`
      : tone !== 'healthy'
        ? resetText
        : undefined

    return {
      tone,
      headerBadge: headerBadgeFor(primary.remainingPercent, tone, t),
      progressPercent: primary.remainingPercent,
      primaryDuration: primary.durationLabel,
      ...(poolLabel ? { poolLabel } : {}),
      ...(secondary
        ? {
            secondaryDuration: secondary.durationLabel,
            secondaryPercent: secondary.remainingPercent
          }
        : {}),
      leftLabel: `${primary.durationLabel} ${primary.remainingPercent}%`,
      ...(rightLabel ? { rightLabel } : {}),
      tooltipLines:
        resetText && !tooltipLines.some((line) => line.includes(resetText))
          ? [...tooltipLines, resetText]
          : tooltipLines
    }
  }

  const windows: WindowCandidate[] = []
  if (reading.session) {
    windows.push({
      durationLabel: compactDurationLabel(reading.session.windowMinutes),
      remainingPercent: remainingOf(reading.session),
      window: reading.session
    })
  }
  if (reading.weekly) {
    windows.push({
      durationLabel: compactDurationLabel(reading.weekly.windowMinutes),
      remainingPercent: remainingOf(reading.weekly),
      window: reading.weekly
    })
  }
  if (windows.length === 0 && reading.buckets && reading.buckets.length > 0) {
    for (const bucket of reading.buckets) {
      windows.push({
        durationLabel: compactDurationLabel(bucket.windowMinutes),
        remainingPercent: remainingOf(bucket),
        window: bucket
      })
    }
  }
  const primary = windows[0]
  if (!primary) {
    return null
  }
  const secondary = windows[1]
  const tone = toneForPercent(primary.remainingPercent)
  const resetText = formatQuotaResetCountdown(primary.window.resetsAt, now, t)
  const rightLabel = secondary
    ? `${secondary.durationLabel} ${secondary.remainingPercent}%`
    : resetText

  return {
    tone,
    headerBadge: headerBadgeFor(primary.remainingPercent, tone, t),
    progressPercent: primary.remainingPercent,
    primaryDuration: primary.durationLabel,
    ...(secondary
      ? {
          secondaryDuration: secondary.durationLabel,
          secondaryPercent: secondary.remainingPercent
        }
      : {}),
    leftLabel: `${primary.durationLabel} ${primary.remainingPercent}%`,
    ...(rightLabel ? { rightLabel } : {}),
    tooltipLines:
      resetText && !tooltipLines.some((line) => line.includes(resetText))
        ? [...tooltipLines, resetText]
        : tooltipLines
  }
}

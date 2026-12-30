// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9
// packages/shared/src/usageLimits.ts (MIT, Copyright 2026 T3 Tools Inc.)
import type { Translate } from '@/i18n/use-translate'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { formatWindowLabel } from '../../../../../shared/agent-usage/rate-limits/rate-limit-window-label'

const MINUTE = 60_000

export type LimitPace = 'ahead' | 'on' | 'under'

export type UsageLimitWindow = {
  readonly id: string
  readonly label: string
  readonly usedPercent: number
  readonly windowDurationMins?: number | undefined
  readonly resetsAt?: number | null | undefined
}

export type UsageLimitProviderGroup = {
  readonly id: ProviderRateLimits['provider']
  readonly label: string
  readonly plan?: string | undefined
  readonly color: string
  readonly status: ProviderRateLimits['status']
  readonly error?: string | undefined
  readonly windows: readonly UsageLimitWindow[]
}

const PROVIDER_LIMIT_COLORS: Record<ProviderRateLimits['provider'], string> = {
  codex: 'var(--foreground)',
  claude: '#d97757',
  antigravity: '#8b5cf6',
  'opencode-go': '#5b9bbd',
  kimi: '#3b82f6',
  minimax: '#ec4899',
  grok: '#a1a1aa',
  cursor: '#10b981',
  zcode: '#f59e0b',
  muse: '#0866ff'
}

export function limitBarColor(provider: ProviderRateLimits['provider']): string {
  return PROVIDER_LIMIT_COLORS[provider] ?? 'var(--foreground)'
}

export function remainingPercent(window: Pick<UsageLimitWindow, 'usedPercent'>): number {
  return Math.round(100 - Math.max(0, Math.min(100, window.usedPercent)))
}

function validResetMillis(resetsAt: number | null | undefined): number | null {
  if (resetsAt == null || !Number.isFinite(resetsAt)) {
    return null
  }
  return resetsAt
}

export function elapsedShare(
  window: Pick<UsageLimitWindow, 'resetsAt' | 'windowDurationMins'>,
  now: number
): number | null {
  const resetsAt = validResetMillis(window.resetsAt)
  if (resetsAt === null || window.windowDurationMins === undefined) {
    return null
  }
  const length = window.windowDurationMins * MINUTE
  if (length <= 0) {
    return null
  }
  return Math.max(0, Math.min(1, (length - (resetsAt - now)) / length))
}

// Bars show quota remaining, so even pace tracks time remaining.
export function paceRemainingPercent(
  window: Pick<UsageLimitWindow, 'resetsAt' | 'windowDurationMins'>,
  now: number
): number | null {
  const elapsed = elapsedShare(window, now)
  return elapsed === null ? null : Math.round((1 - elapsed) * 100)
}

export function paceOf(
  window: Pick<UsageLimitWindow, 'usedPercent' | 'resetsAt' | 'windowDurationMins'>,
  now: number
): LimitPace | null {
  const elapsed = elapsedShare(window, now)
  if (elapsed === null) {
    return null
  }
  const gap = window.usedPercent - elapsed * 100
  if (gap > 5) {
    return 'ahead'
  }
  if (gap < -5) {
    return 'under'
  }
  return 'on'
}

function collectProviderWindows(limits: ProviderRateLimits, t: Translate): UsageLimitWindow[] {
  const windows: UsageLimitWindow[] = []
  if (limits.session) {
    windows.push({
      id: 'session',
      label: formatWindowLabel(limits.session.windowMinutes),
      usedPercent: limits.session.usedPercent,
      windowDurationMins: limits.session.windowMinutes ?? undefined,
      resetsAt: limits.session.resetsAt
    })
  }
  if (limits.weekly) {
    windows.push({
      id: 'weekly',
      label: t('t3Usage.limitsWeekly', 'Weekly'),
      usedPercent: limits.weekly.usedPercent,
      windowDurationMins: limits.weekly.windowMinutes ?? 7 * 24 * 60,
      resetsAt: limits.weekly.resetsAt
    })
  }
  if (limits.fableWeekly) {
    windows.push({
      id: 'fableWeekly',
      label: t('auto.components.status.bar.StatusBar.54e8d6bb2d', 'Fable'),
      usedPercent: limits.fableWeekly.usedPercent,
      windowDurationMins: limits.fableWeekly.windowMinutes ?? 7 * 24 * 60,
      resetsAt: limits.fableWeekly.resetsAt
    })
  }
  if (limits.monthly && !limits.session && !limits.weekly) {
    windows.push({
      id: 'monthly',
      label: formatWindowLabel(limits.monthly.windowMinutes),
      usedPercent: limits.monthly.usedPercent,
      windowDurationMins: limits.monthly.windowMinutes ?? 30 * 24 * 60,
      resetsAt: limits.monthly.resetsAt
    })
  }
  if (limits.buckets && limits.buckets.length > 0) {
    for (const bucket of limits.buckets) {
      const label = bucket.name.trim()
      if (!label) {
        continue
      }
      windows.push({
        id: `bucket:${label}`,
        label,
        usedPercent: bucket.usedPercent,
        windowDurationMins: bucket.windowMinutes > 0 ? bucket.windowMinutes : undefined,
        resetsAt: bucket.resetsAt
      })
    }
  }
  return windows
}

export function rateLimitsToUsageLimitGroups(
  rateLimits: RateLimitState,
  t: Translate
): UsageLimitProviderGroup[] {
  const ordered: (ProviderRateLimits | null | undefined)[] = [
    rateLimits.codex,
    rateLimits.claude,
    rateLimits.antigravity,
    rateLimits.cursor,
    rateLimits.opencodeGo,
    rateLimits.minimax,
    rateLimits.grok,
    rateLimits.kimi,
    rateLimits.zcode,
    rateLimits.muse
  ]
  const groups: UsageLimitProviderGroup[] = []
  for (const limits of ordered) {
    if (!limits) {
      continue
    }
    const windows = collectProviderWindows(limits, t)
    if (windows.length === 0 && limits.status === 'idle') {
      continue
    }
    groups.push({
      id: limits.provider,
      label: getProviderDisplayName(limits.provider),
      plan: limits.planType ?? undefined,
      color: limitBarColor(limits.provider),
      status: limits.status,
      error: limits.error ?? undefined,
      windows
    })
  }
  return groups
}

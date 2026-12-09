import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  CodexRateLimitWindowsSnapshot,
  CodexRateWindowSnapshot
} from '../../../rate-limits/providers/codex/codex-rate-limit-window-classification'

export type CodexCachedQuotaSnapshot = {
  snapshot: CodexRateLimitWindowsSnapshot
  observedAt: number
}

function toCodexWindow(window: RateLimitWindow | null): CodexRateWindowSnapshot | null {
  if (!window || !Number.isFinite(window.usedPercent) || window.usedPercent < 0) {
    return null
  }
  const resetsAt =
    window.resetsAt !== null && Number.isFinite(window.resetsAt) && window.resetsAt > 0
      ? Math.floor(window.resetsAt / 1000)
      : null
  return {
    usedPercent: window.usedPercent,
    windowDurationMins:
      Number.isFinite(window.windowMinutes) && window.windowMinutes > 0
        ? window.windowMinutes
        : null,
    resetsAt
  }
}

export function codexQuotaSnapshotFromRateLimits(
  limits: ProviderRateLimits | null | undefined
): CodexCachedQuotaSnapshot | null {
  if (!limits || limits.status !== 'ok') {
    return null
  }
  const primary = toCodexWindow(limits.session)
  const secondary = toCodexWindow(limits.weekly)
  if (!primary && !secondary) {
    return null
  }
  return {
    observedAt: Number.isFinite(limits.updatedAt) ? limits.updatedAt : Date.now(),
    snapshot: {
      ...(primary ? { primary } : {}),
      ...(secondary ? { secondary } : {}),
      ...(limits.planType !== undefined ? { planType: limits.planType } : {})
    }
  }
}

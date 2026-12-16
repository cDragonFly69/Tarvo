import type { ExtraUsageBalance, ProviderRateLimits } from './rate-limit-types'
import { quotaReserveReached } from './quota-reserve-threshold'

function overageCarriesTurns(extra: ExtraUsageBalance | null | undefined): boolean {
  if (!extra?.enabled) {
    return false
  }
  if (extra.unit === 'credits') {
    return extra.unlimited || extra.balance > 0
  }
  return extra.spentPercent !== null ? extra.spentPercent < 100 : (extra.balance ?? 0) > 0
}

/** When the account's spent windows all reset: undefined when none blocks every model, null when
 *  one does but its reset is unknown. Model-only windows (Fable, buckets) never block all turns.
 *  With `coveringAt`, only a window known to have begun by then counts. */
export function rateLimitSpentUntil(
  limits: ProviderRateLimits,
  coveringAt = Number.POSITIVE_INFINITY,
  reservePercent = 0
): number | null | undefined {
  if (reservePercent === 0 && overageCarriesTurns(limits.extraUsage)) {
    return undefined
  }
  let until: number | null | undefined
  for (const window of [limits.session, limits.weekly, limits.monthly]) {
    if (!window || !quotaReserveReached(window.usedPercent, reservePercent)) {
      continue
    }
    if (window.resetsAt === null || !Number.isFinite(window.resetsAt)) {
      // Its start is unknown too, so it never shows it had begun by `coveringAt`.
      if (Number.isFinite(coveringAt)) {
        continue
      }
      return null
    }
    if (window.resetsAt - window.windowMinutes * 60_000 > coveringAt) {
      continue
    }
    until = Math.max(until ?? window.resetsAt, window.resetsAt)
  }
  return until
}

/** Whether the reading affirmatively shows turns can run: an account-wide window with room, or
 *  overage that carries turns. A reading with neither shows nothing, not room. */
export function rateLimitShowsRoom(limits: ProviderRateLimits, reservePercent = 0): boolean {
  if (reservePercent === 0 && overageCarriesTurns(limits.extraUsage)) {
    return true
  }
  const windows = [limits.session, limits.weekly, limits.monthly]
  return (
    windows.some(Boolean) &&
    windows.every(
      (window) => !window || (Number.isFinite(window.usedPercent) && window.usedPercent >= 0)
    ) &&
    rateLimitSpentUntil(limits, undefined, reservePercent) === undefined
  )
}

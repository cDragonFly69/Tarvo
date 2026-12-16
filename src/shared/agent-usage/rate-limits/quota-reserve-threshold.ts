export const DEFAULT_QUOTA_RESERVE_PERCENT = 1
/** Floating point drift tolerance for `100 - usedPercent <= reservePercent`. */
const PERCENT_EPSILON = 1e-9

/** True when a usage window's remaining quota is at or below the protected reserve. */
export function quotaReserveReached(
  usedPercent: unknown,
  reservePercent = DEFAULT_QUOTA_RESERVE_PERCENT
): boolean {
  if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent)) {
    return false
  }
  if (!Number.isFinite(reservePercent) || reservePercent < 0) {
    return false
  }
  const used = Math.min(100, Math.max(0, usedPercent))
  return 100 - used <= reservePercent + PERCENT_EPSILON
}

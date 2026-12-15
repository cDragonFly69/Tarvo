import type { PluginMarketplaceCachedSnapshot } from './plugin-marketplace-store'

/** Automatic catalog refreshes reuse snapshots younger than this, aligned with the 6h auto-update pass. */
export const PLUGIN_MARKETPLACE_REFRESH_TTL_MS = 6 * 60 * 60 * 1000
/** A source with no usable snapshot waits this long after a failed attempt before automatic retry. */
export const PLUGIN_MARKETPLACE_MISSING_RETRY_MS = 15 * 60 * 1000

export type MarketplaceSnapshotFreshness = Pick<PluginMarketplaceCachedSnapshot, 'fetchedAt'>

/** Future timestamps mean the clock moved backwards, so treat them as expired rather than fresh. */
export function isWithinFreshnessWindow(timestamp: number, now: number, windowMs: number): boolean {
  const age = now - timestamp
  return windowMs > 0 && age >= 0 && age < windowMs
}

export function isMarketplaceSnapshotFresh(
  snapshot: MarketplaceSnapshotFreshness | null,
  now: number,
  ttlMs = PLUGIN_MARKETPLACE_REFRESH_TTL_MS
): boolean {
  return snapshot !== null && isWithinFreshnessWindow(snapshot.fetchedAt, now, ttlMs)
}

/** Automatic refreshes skip fresh snapshots and failed attempts inside their retry window. */
export function isAutomaticMarketplaceRefreshDue(input: {
  snapshot: MarketplaceSnapshotFreshness | null
  lastAttemptAt: number | undefined
  now: number
  ttlMs?: number
  missingRetryMs?: number
}): boolean {
  const ttlMs = input.ttlMs ?? PLUGIN_MARKETPLACE_REFRESH_TTL_MS
  if (input.snapshot) {
    if (isMarketplaceSnapshotFresh(input.snapshot, input.now, ttlMs)) {
      return false
    }
    if (
      input.lastAttemptAt !== undefined &&
      isWithinFreshnessWindow(input.lastAttemptAt, input.now, ttlMs)
    ) {
      return false
    }
    return true
  }
  const missingRetryMs = input.missingRetryMs ?? PLUGIN_MARKETPLACE_MISSING_RETRY_MS
  return !(
    input.lastAttemptAt !== undefined &&
    isWithinFreshnessWindow(input.lastAttemptAt, input.now, missingRetryMs)
  )
}

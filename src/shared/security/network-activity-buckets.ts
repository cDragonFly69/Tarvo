export const NETWORK_ACTIVITY_BUCKET_COUNT = 12
export const NETWORK_ACTIVITY_BUCKET_MS = 1000

export function activityBucketStart(now: number): number {
  return Math.floor(now / NETWORK_ACTIVITY_BUCKET_MS) * NETWORK_ACTIVITY_BUCKET_MS
}

export const IDLE_ACTIVITY_BUCKETS: readonly number[] = Object.freeze(
  Array.from({ length: NETWORK_ACTIVITY_BUCKET_COUNT }, () => 0)
)

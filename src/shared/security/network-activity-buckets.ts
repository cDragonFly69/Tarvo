export const NETWORK_ACTIVITY_BUCKET_COUNT = 12

export const IDLE_ACTIVITY_BUCKETS: readonly number[] = Object.freeze(
  Array.from({ length: NETWORK_ACTIVITY_BUCKET_COUNT }, () => 0)
)

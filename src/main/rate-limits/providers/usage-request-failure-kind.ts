import type { UsageRateLimitFailureKind } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { classifyThrownUsageRequestErrorViaRust } from '../rust-stream-errors-client'

export async function classifyThrownUsageRequestError(
  error: unknown
): Promise<Extract<UsageRateLimitFailureKind, 'network' | 'parse'>> {
  // Delegate to tavro-rust (Domain 7.5); missing binary fails explicitly without TS fallback.
  const classified = await classifyThrownUsageRequestErrorViaRust(error)
  return classified.failureKind
}

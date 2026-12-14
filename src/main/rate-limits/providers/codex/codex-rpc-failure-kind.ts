import type { UsageRateLimitFailureKind } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { classifyCodexRpcFailureKindViaRust } from '../../rust-stream-errors-client'

export async function classifyCodexRpcErrorFailureKind(
  message: string
): Promise<UsageRateLimitFailureKind | undefined> {
  // Delegate to tavro-rust (Domain 7.5); missing binary fails explicitly without TS fallback.
  const classified = await classifyCodexRpcFailureKindViaRust(message)
  return classified.failureKind
}

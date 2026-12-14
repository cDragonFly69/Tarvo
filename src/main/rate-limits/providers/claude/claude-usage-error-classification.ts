import type { UsageRateLimitFailureKind } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { classifyClaudeOAuthUsageErrorViaRust } from '../../rust-stream-errors-client'
import { ClaudeUsageRequestError, OAuthUsageError } from './claude-oauth-usage-error'

export type ClaudeUsageErrorClassification = {
  failureKind: UsageRateLimitFailureKind
  shouldAttemptCliFallback: boolean
  shouldAttemptDelegatedRefresh: boolean
  terminal: boolean
}

export async function classifyClaudeOAuthUsageError(
  error: unknown
): Promise<ClaudeUsageErrorClassification> {
  const input =
    error instanceof OAuthUsageError
      ? { kind: 'oauth' as const, status: error.status, message: error.message }
      : error instanceof ClaudeUsageRequestError
        ? {
            kind: 'request' as const,
            message: error.message,
            requestFailureKind: error.failureKind
          }
        : {
            kind: 'unknown' as const,
            message: error instanceof Error ? error.message : String(error)
          }
  const classified = await classifyClaudeOAuthUsageErrorViaRust(input)
  return {
    failureKind: classified.failureKind,
    shouldAttemptCliFallback: classified.shouldAttemptCliFallback,
    shouldAttemptDelegatedRefresh: classified.shouldAttemptDelegatedRefresh,
    terminal: classified.terminal
  }
}

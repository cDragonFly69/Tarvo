import type { AgentSessionRecord } from '../agent-session-record'
import { isNativeLocalLocation } from '../../../execution-host/execution-host'
import type { ProviderRateLimits } from '../../../agent-usage/rate-limits/rate-limit-types'
import type { CodexResetCreditExpectedScope } from '../../../agent-accounts/codex/codex-reset-credit-scope'

/** Which account the chat's pinned home holds; the client owns the copy. */
export type AgentSessionUsageAccount =
  // displayName is absent from hosts older than account names.
  | { kind: 'managed'; email: string; displayName?: string }
  | { kind: 'system' }
  // An Tavro-shared home may hold a different account now; only a live chat knows its email.
  | { kind: 'shared'; email?: string }

export type AgentSessionAccountUsage =
  | {
      status: 'ok'
      provider?: string
      account: AgentSessionUsageAccount
      rateLimits: ProviderRateLimits
      payAsYouGo?: {
        providerLabel: string
        routeLabel?: string
      }
      reset?: {
        available: number
        expiresAt?: number | null
        expectedScope: CodexResetCreditExpectedScope
      }
    }
  | { status: 'unsupported'; provider?: string; reason: 'codexVersion' | 'apiKeyAuth' }
  | { status: 'failed'; provider?: string }

export function supportsSessionAccountUsage(
  record: Pick<AgentSessionRecord, 'provider' | 'location'> | undefined | null
): boolean {
  if (!record?.provider) {
    return false
  }
  return isNativeLocalLocation(record.location)
}

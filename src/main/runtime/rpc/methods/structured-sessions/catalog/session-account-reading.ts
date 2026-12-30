import type { AgentSessionRecord } from '../../../../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionAccountHomePath } from '../../../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { readAgentRateLimits } from '../../../../../../shared/agent-usage/rate-limits/agent-rate-limit-lookup'
import { subscriptionAccountId } from '../../../../../../shared/cc-switch/cc-switch-subscriptions'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { antigravityAccountIdForHome } from '../../../../../antigravity/antigravity-account-home'
import { accountSource } from '../../../../../cc-switch/cc-switch-native-account'

/** The saved account the chat runs on; undefined for a provider with one login. */
export function usageAccountId(
  record: Pick<AgentSessionRecord, 'provider' | 'accountHome'>,
  settings: Partial<Pick<GlobalSettings, 'claudeManagedAccounts'>>
): string | undefined {
  if (record.provider === 'antigravity') {
    return antigravityAccountIdForHome(record.accountHome) ?? undefined
  }
  if (record.provider !== 'claude') {
    return undefined
  }
  const home = agentSessionAccountHomePath(record.accountHome)
  const { providerId } = accountSource('claude', home, settings)
  return providerId ? subscriptionAccountId(providerId) : undefined
}

/** The chat's own account's reading, which is not the selected one's when they differ. */
export function sessionAccountReading(
  state: RateLimitState | null | undefined,
  provider: string,
  accountId: string | undefined
): ProviderRateLimits | null {
  const others =
    provider === 'claude'
      ? state?.inactiveClaudeAccounts
      : provider === 'antigravity'
        ? state?.inactiveAntigravityAccounts
        : undefined
  const other = others?.find((entry) => entry.accountId === accountId)
  if (!other) {
    return readAgentRateLimits(state, provider)
  }
  return (
    other.rateLimits ?? {
      provider: provider === 'claude' ? 'claude' : 'antigravity',
      session: null,
      weekly: null,
      updatedAt: other.updatedAt,
      error: null,
      status: 'idle'
    }
  )
}

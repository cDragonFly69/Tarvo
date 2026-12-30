import {
  agentSessionAccountHomePath,
  agentSessionAccountHomesEqual,
  pinnedAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { subscriptionAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import { accountSource, type RouteSettings } from './cc-switch-native-account'
import { subscriptionHomeForAccount } from './cc-switch-subscription-home'

/** The account a started Claude or Codex chat stays on while another is selected; null when the two
 *  agree, or once its account is gone, so its start follows the selection. */
export async function chatOwnAccountHome(
  record: AgentSessionRecord,
  settings: RouteSettings,
  readSelected: () => Promise<AgentSessionAccountHome | null>,
  prepare = false
): Promise<AgentSessionAccountHome | null> {
  const { provider, location } = record
  const own = pinnedAgentSessionAccountHome(record)
  if (
    !own ||
    record.ccSwitch ||
    (provider !== 'claude' && provider !== 'codex') ||
    location.wslDistro !== null
  ) {
    return null
  }
  const { providerId } = accountSource(provider, agentSessionAccountHomePath(own), settings)
  const accountId = providerId && subscriptionAccountId(providerId)
  if (!accountId) {
    return null
  }
  const selected = await readSelected()
  return selected && agentSessionAccountHomesEqual(selected, own)
    ? null
    : subscriptionHomeForAccount(provider, accountId, settings, prepare)
}

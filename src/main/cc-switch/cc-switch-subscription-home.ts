import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { LegacyAgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { subscriptionAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import {
  prepareTavroIsolatedCodexHomeForLaunch,
  resolveTavroIsolatedCodexHomePath
} from '../codex/configuration/homes/codex-isolated-home'
import { CodexManagedHomePath } from '../codex-accounts/managed-homes/codex-managed-home-path'
import { getClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-installed-router'

/** A chat's explicit subscription never changes the host's default account. */
export async function ccSwitchSubscriptionHome(
  record: Pick<AgentSessionRecord, 'provider' | 'ccSwitch'>,
  settings: Partial<Pick<GlobalSettings, 'codexManagedAccounts' | 'claudeManagedAccounts'>>,
  prepare = false
): Promise<LegacyAgentSessionAccountHome | null> {
  const id = record.ccSwitch && subscriptionAccountId(record.ccSwitch.route.providerId)
  if (id === undefined) {
    return null
  }
  return subscriptionHomeForAccount(record.provider, id, settings, prepare)
}

export async function subscriptionHomeForAccount(
  provider: string,
  id: string,
  settings: Partial<Pick<GlobalSettings, 'codexManagedAccounts' | 'claudeManagedAccounts'>>,
  prepare = false
): Promise<LegacyAgentSessionAccountHome> {
  if (provider === 'codex') {
    if (id === 'system') {
      // System-default Codex chats run in Tavro's isolated home, never the shared ~/.codex.
      return {
        variable: 'CODEX_HOME',
        path: prepare
          ? await prepareTavroIsolatedCodexHomeForLaunch()
          : resolveTavroIsolatedCodexHomePath()
      }
    }
    const account = settings.codexManagedAccounts?.find((entry) => entry.id === id)
    if (!account || account.managedHomeRuntime === 'wsl') {
      throw new Error(
        'The selected Codex subscription account is no longer available on this host.'
      )
    }
    const home = new CodexManagedHomePath().assertHostOwnership(account.managedHomePath, id)
    return { variable: 'CODEX_HOME', path: home }
  }
  if (provider !== 'claude') {
    throw new Error('Unsupported subscription client.')
  }
  const router = getClaudeProfileRouter()
  if (!router) {
    throw new Error('Claude subscription accounts are not ready.')
  }
  if (id === 'system') {
    return { variable: 'CLAUDE_CONFIG_DIR', path: router.systemDefaultHome() }
  }
  const account = settings.claudeManagedAccounts?.find((entry) => entry.id === id)
  if (!account || account.managedAuthRuntime === 'wsl') {
    throw new Error('The selected Claude subscription account is no longer available on this host.')
  }
  const home = router.coveredBySystemDefault(id)
    ? router.systemDefaultHome()
    : prepare
      ? await router.prepareAccount(id)
      : router.accountHome(id)
  return { variable: 'CLAUDE_CONFIG_DIR', path: home }
}

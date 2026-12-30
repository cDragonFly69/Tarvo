import type { LegacyAgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { ClaudeAccountRecipe } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-acquired-account'
import type { ClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-router'
import { applyClaudeEnvPatch } from '../../../claude-accounts/runtime-auth/environment'
import { claudeConfigDirEnvPatch } from './claude-config-dir-pin'
import { resolveStructuredClaudeAccountHomePath } from '../../../runtime/agent-session/environment/structured-agent-account-home'

/** The home the record pins, and the prepared home of an account the chat stays on while another is
 *  selected; a null `ownHome` follows the selection. */
export type ClaudeLaunchHomes = {
  accountHome: LegacyAgentSessionAccountHome
  ownHome: string | null
}

/** The account a launch runs under is the chat's own (`ownHome`), else the current
 *  selection; the receipt records what it used. */
export async function prepareClaudeLaunchAccount(
  router: ClaudeProfileRouter | undefined,
  env: Record<string, string>,
  { accountHome, ownHome }: ClaudeLaunchHomes
): Promise<ClaudeAccountRecipe> {
  if (!router) {
    return { route: 'system', home: accountHome.path, configDir: env.CLAUDE_CONFIG_DIR ?? null }
  }
  if (ownHome) {
    const { accountId, envPatch } = router.ownAccountLaunch(ownHome)
    applyClaudeEnvPatch(env, envPatch)
    return accountId
      ? { route: 'managed', accountId, home: ownHome }
      : { route: 'system', home: ownHome, configDir: env.CLAUDE_CONFIG_DIR ?? null }
  }
  const preparation = await router.prepareLaunch()
  const home =
    preparation.provenance === 'system'
      ? await resolveStructuredClaudeAccountHomePath({
          launchEnv: env,
          wslDistro: null,
          getClaudeConfigDirectory: () => router.systemDefaultHome()
        })
      : preparation.configDir
  applyClaudeEnvPatch(env, preparation.envPatch)
  return preparation.provenance.startsWith('profile:')
    ? { route: 'managed', accountId: preparation.provenance.slice('profile:'.length), home }
    : { route: 'system', home, configDir: env.CLAUDE_CONFIG_DIR ?? null }
}

/** Pins the account a launch would run under now, without preparing its folder: managed settings
 *  can refuse flags per account, so flag checks must ask as that account. */
export async function withClaudeLaunchAccountPin(
  router: ClaudeProfileRouter | undefined,
  env: Record<string, string>,
  { accountHome, ownHome }: ClaudeLaunchHomes
): Promise<Record<string, string>> {
  const home = router
    ? (ownHome ??
      (await resolveStructuredClaudeAccountHomePath({
        launchEnv: env,
        wslDistro: null,
        purpose: 'identity',
        getClaudeConfigDirectory: () => router.systemDefaultHome()
      })))
    : accountHome.path
  return { ...env, ...claudeConfigDirEnvPatch(home, { env }) }
}

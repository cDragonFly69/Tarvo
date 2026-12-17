import type { CcSwitchNativeAccount } from '../../shared/cc-switch/cc-switch-types'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { CodexRateLimitAccountsState } from '../../shared/agent-accounts/managed-account-types'
import { getManagedAccountDisplayName } from '../../shared/agent-accounts/managed-account-display-names'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'
import { getSystemCodexHomePath } from '../codex/configuration/homes/codex-home-paths'
import { resolveTavroIsolatedCodexHomePath } from '../codex/configuration/homes/codex-isolated-home'
import { projectCcSwitchNativeAccountViaRust } from '../rate-limits/rust-account-projection-client'
import { getClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-installed-router'
import { subscriptionAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'

export type RouteSettings = Partial<
  Pick<GlobalSettings, 'agentDefaultEnv' | 'codexManagedAccounts' | 'claudeManagedAccounts'>
>

export function accountSource(
  app: 'claude' | 'codex',
  home: string | null,
  settings: RouteSettings,
  providerId?: string
) {
  const router = app === 'claude' ? getClaudeProfileRouter() : undefined
  const accounts = app === 'codex' ? settings.codexManagedAccounts : settings.claudeManagedAccounts
  const id = providerId && subscriptionAccountId(providerId)
  const account = accounts?.find((entry) => {
    if (providerId) {
      return entry.id === id
    }
    const path = 'managedHomePath' in entry ? entry.managedHomePath : router?.accountHome(entry.id)
    return (
      home &&
      path &&
      normalizeRuntimePathForComparison(home) === normalizeRuntimePathForComparison(path)
    )
  })
  const systemHomes =
    app === 'codex'
      ? [getSystemCodexHomePath(), resolveTavroIsolatedCodexHomePath()]
      : router?.systemDefaultHome()
        ? [router.systemDefaultHome()]
        : []
  const isSystem =
    home &&
    systemHomes.some(
      (system) =>
        normalizeRuntimePathForComparison(system) === normalizeRuntimePathForComparison(home)
    )
  return {
    providerId:
      providerId ?? (account ? `account:${account.id}` : isSystem ? 'account:system' : undefined),
    providerLabel:
      account?.email ??
      (app === 'claude' && (isSystem || id === 'system')
        ? router?.systemDefaultLogin()?.email
        : undefined)
  }
}

export type CcSwitchAccountReaders = {
  getSettings: () => RouteSettings &
    Pick<GlobalSettings, 'codexManagedAccounts' | 'managedAccountDisplayNames' | 'agentDefaultEnv'>
  readCodexAccounts: () => Promise<CodexRateLimitAccountsState>
}

/** Match the catalog's account home, never the global selection of a different running chat. */
export async function readCcSwitchNativeAccount(
  home: string,
  source: CcSwitchNativeAccount['source'],
  readers: CcSwitchAccountReaders
): Promise<CcSwitchNativeAccount> {
  const settings = readers.getSettings()
  const normalized = normalizeRuntimePathForComparison(home)
  const systemHomes = [getSystemCodexHomePath(), resolveTavroIsolatedCodexHomePath()]
  const matchedSystemHome = systemHomes.find(
    (candidate) => normalizeRuntimePathForComparison(candidate) === normalized
  )
  const normalizedSystem = normalizeRuntimePathForComparison(
    matchedSystemHome ?? getSystemCodexHomePath()
  )
  const managedAccounts = settings.codexManagedAccounts.map((entry) => ({
    id: entry.id,
    email: entry.email,
    normalizedHomePath: normalizeRuntimePathForComparison(entry.managedHomePath),
    managedHomeRuntime: entry.managedHomeRuntime ?? null,
    displayName:
      getManagedAccountDisplayName(settings.managedAccountDisplayNames, 'codex', entry.id) ?? null
  }))
  const matchedManaged = managedAccounts.find(
    (entry) => entry.managedHomeRuntime !== 'wsl' && entry.normalizedHomePath === normalized
  )
  const systemDefault =
    !matchedManaged && normalized === normalizedSystem
      ? (await readers.readCodexAccounts()).systemDefault
      : undefined
  const identity = await projectCcSwitchNativeAccountViaRust({
    normalizedHome: normalized,
    normalizedSystemCodexHome: normalizedSystem,
    source,
    managedAccounts,
    systemDefault: systemDefault
      ? {
          hasAuth: systemDefault.hasAuth,
          authKind: systemDefault.authKind,
          email: systemDefault.email
        }
      : null
  })
  return identity.kind === 'account'
    ? { ...identity, accountId: matchedManaged?.id ?? 'system' }
    : identity
}

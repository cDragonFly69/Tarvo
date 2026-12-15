import type { CcSwitchNativeAccount } from '../../shared/cc-switch/cc-switch-types'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { CodexRateLimitAccountsState } from '../../shared/agent-accounts/managed-account-types'
import { getManagedAccountDisplayName } from '../../shared/agent-accounts/managed-account-display-names'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'
import { getSystemCodexHomePath } from '../codex/configuration/homes/codex-home-paths'
import { projectCcSwitchNativeAccountViaRust } from '../rate-limits/rust-account-projection-client'

export type CcSwitchAccountReaders = {
  getSettings: () => Pick<GlobalSettings, 'codexManagedAccounts' | 'managedAccountDisplayNames'>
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
  const normalizedSystem = normalizeRuntimePathForComparison(getSystemCodexHomePath())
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

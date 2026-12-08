import type { CcSwitchNativeAccount } from '../../shared/cc-switch/cc-switch-types'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { CodexRateLimitAccountsState } from '../../shared/agent-accounts/managed-account-types'
import { getManagedAccountDisplayName } from '../../shared/agent-accounts/managed-account-display-names'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'
import { getSystemCodexHomePath } from '../codex/configuration/homes/codex-home-paths'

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
  const account = settings.codexManagedAccounts.find(
    (entry) =>
      entry.managedHomeRuntime !== 'wsl' &&
      normalizeRuntimePathForComparison(entry.managedHomePath) === normalized
  )
  if (account) {
    const displayName = getManagedAccountDisplayName(
      settings.managedAccountDisplayNames,
      'codex',
      account.id
    )
    return {
      kind: 'account',
      email: account.email,
      ...(displayName ? { displayName } : {}),
      source
    }
  }
  if (normalized !== normalizeRuntimePathForComparison(getSystemCodexHomePath())) {
    return { kind: 'unknown', source }
  }
  const { systemDefault } = await readers.readCodexAccounts()
  if (systemDefault?.authKind === 'api-key') {
    return { kind: 'api-key', source }
  }
  if (systemDefault?.authKind === 'oauth' && systemDefault.email) {
    return { kind: 'account', email: systemDefault.email, source }
  }
  return { kind: systemDefault?.hasAuth === false ? 'signed-out' : 'unknown', source }
}

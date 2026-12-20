import { createHash } from 'node:crypto'
import type {
  CodexManagedAccountSummary,
  CodexRateLimitAccountsState,
  CodexSystemDefaultIdentity
} from '../../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { CodexAccountIdentity } from '../../codex-accounts/credentials/codex-account-identity'
import { CodexManagedHomePath } from '../../codex-accounts/managed-homes/codex-managed-home-path'
import { getSystemCodexHomePath } from '../../codex/configuration/homes/codex-home-paths'
import { studioAccountIdentity } from './image-studio-account-identity'

export type StudioCodexAccount = Pick<
  CodexManagedAccountSummary,
  'id' | 'email' | 'displayName' | 'providerAccountId' | 'managedHomeRuntime'
> & { source: 'system' | 'managed' }

function systemAccount(identity?: CodexSystemDefaultIdentity): StudioCodexAccount | undefined {
  if (!identity?.hasAuth || identity.authKind !== 'oauth' || !identity.email?.trim()) {
    return undefined
  }
  const email = identity.email.trim()
  const identityKey = JSON.stringify([email.toLowerCase(), identity.providerAccountId])
  return {
    // A changed login invalidates the old selection instead of silently using another account.
    id: `system:${createHash('sha256').update(identityKey).digest('hex')}`,
    email,
    providerAccountId: identity.providerAccountId,
    source: 'system'
  }
}

export function studioCodexAccounts(state: CodexRateLimitAccountsState): StudioCodexAccount[] {
  const current = systemAccount(state.systemDefault)
  return [
    ...(current ? [current] : []),
    ...state.accounts.map((account) => ({ ...account, source: 'managed' as const }))
  ]
}

export async function studioCodexAccountHome(
  account: StudioCodexAccount,
  settings: Pick<GlobalSettings, 'codexManagedAccounts'>
): Promise<string> {
  const homes = new CodexManagedHomePath()
  if (account.source === 'system') {
    const identity = new CodexAccountIdentity((path, id) => homes.assert(path, id))
    if (systemAccount(await identity.resolveSystemDefault(null))?.id !== account.id) {
      throw new Error('客户端登录账号已变更，请重新检测并选择账号。')
    }
    return getSystemCodexHomePath()
  }
  const configured = settings.codexManagedAccounts.find((entry) => entry.id === account.id)
  if (!configured || studioAccountIdentity(configured) !== studioAccountIdentity(account)) {
    throw new Error('Tavro 中的账号已变更，请重新选择。')
  }
  if (configured.managedHomeRuntime === 'wsl') {
    throw new Error('此账号位于 WSL，生图区需要本机 Codex 账号。')
  }
  return homes.assertHostOwnership(configured.managedHomePath, configured.id)
}

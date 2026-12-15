import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  extractAntigravityPlanType,
  type AntigravityNativeCredential
} from './native-credential-codec'
import type { AntigravityAccountVault, StoredAntigravityAccount } from './native-account-store'
import { projectAntigravityAccountStateViaRust } from '../rate-limits/rust-account-projection-client'

/** Project display metadata only; credentials never cross the host account boundary. */
export async function projectAntigravityAccountState(
  vault: AntigravityAccountVault,
  current: AntigravityNativeCredential | null,
  active: StoredAntigravityAccount | undefined
): Promise<AntigravityAccountState> {
  return projectAntigravityAccountStateViaRust({
    accounts: vault.accounts.map((account) => ({
      id: account.id,
      email: account.email,
      subject: account.subject,
      hasAvatarUrl: account.avatarUrl !== undefined,
      avatarUrl: account.avatarUrl ?? null,
      planType: account.planType ?? null,
      extractedPlanType: extractAntigravityPlanType(account.credentials),
      authMethod: account.authMethod,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt
    })),
    selectedAccountId: vault.selectedAccountId,
    activeAccountId: active?.id ?? null,
    current: current
      ? {
          identityPresent: current.identity !== null,
          email: current.identity?.email ?? null,
          subject: current.identity?.subject ?? null,
          hasAvatarUrl: current.identity?.avatarUrl !== undefined,
          avatarUrl: current.identity?.avatarUrl ?? null,
          planType: current.planType ?? null,
          authMethod: current.authMethod
        }
      : null
  })
}

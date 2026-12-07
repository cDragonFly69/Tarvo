import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  extractAntigravityPlanType,
  type AntigravityNativeCredential
} from './native-credential-codec'
import type { AntigravityAccountVault, StoredAntigravityAccount } from './native-account-store'

/** Project display metadata only; credentials never cross the host account boundary. */
export function antigravityAccountState(
  vault: AntigravityAccountVault,
  current: AntigravityNativeCredential | null,
  active: StoredAntigravityAccount | undefined
): AntigravityAccountState {
  const subject = current?.identity?.subject ?? active?.subject ?? null
  const avatarUrl =
    active?.avatarUrl !== undefined ? active.avatarUrl : current?.identity?.avatarUrl
  const activePlanType =
    active?.planType ?? (active ? extractAntigravityPlanType(active.credentials) : null)
  const currentPlanType = current?.planType ?? activePlanType ?? null
  return {
    accounts: vault.accounts.map((account) => {
      const { credentials, ...summary } = account
      const planType = summary.planType ?? extractAntigravityPlanType(credentials)
      return planType ? { ...summary, planType } : summary
    }),
    activeAccountId: active?.id ?? null,
    selectedAccountId: vault.selectedAccountId,
    currentAccount: current
      ? {
          email: current.identity ? current.identity.email : (active?.email ?? null),
          subject,
          ...(avatarUrl !== undefined ? { avatarUrl } : {}),
          ...(currentPlanType ? { planType: currentPlanType } : {}),
          authMethod: current.authMethod,
          identityKnown: subject !== null
        }
      : null
  }
}

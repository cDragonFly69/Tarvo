import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../shared/agent-accounts/managed-account-types'
import type { CcSwitchApp } from '../../shared/cc-switch/cc-switch-types'
import type { SubscriptionProvidersInput } from '../rate-limits/rust-account-projection-client'

export function buildSubscriptionProvidersInput(
  app: CcSwitchApp,
  state: CodexRateLimitAccountsState | ClaudeRateLimitAccountsState
): SubscriptionProvidersInput {
  const systemDefaultEmail =
    'systemDefault' in state
      ? (state.systemDefault?.email ?? null)
      : 'systemDefaultEmail' in state
        ? (state.systemDefaultEmail ?? null)
        : null
  const systemDefaultProviderAccountId =
    'systemDefault' in state ? (state.systemDefault?.providerAccountId ?? null) : null
  const systemDefaultWorkspaceAccountId =
    'systemDefault' in state ? (state.systemDefault?.workspaceAccountId ?? null) : null
  const systemDefaultOrganizationUuid =
    'systemDefaultOrganizationUuid' in state ? (state.systemDefaultOrganizationUuid ?? null) : null

  return {
    app,
    activeAccountId: state.activeAccountId,
    systemDefaultEmail,
    systemDefaultProviderAccountId,
    systemDefaultWorkspaceAccountId,
    systemDefaultOrganizationUuid,
    accounts: state.accounts.map((account) => ({
      id: account.id,
      email: account.email,
      displayName: account.displayName ?? null,
      managedRuntime:
        'managedHomeRuntime' in account
          ? (account.managedHomeRuntime ?? null)
          : 'managedAuthRuntime' in account
            ? (account.managedAuthRuntime ?? null)
            : null,
      providerAccountId:
        'providerAccountId' in account ? (account.providerAccountId ?? null) : null,
      workspaceAccountId:
        'workspaceAccountId' in account ? (account.workspaceAccountId ?? null) : null,
      organizationUuid: 'organizationUuid' in account ? (account.organizationUuid ?? null) : null
    }))
  }
}

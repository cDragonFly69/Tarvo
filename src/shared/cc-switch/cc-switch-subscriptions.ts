import type { CcSwitchApp, CcSwitchProvider } from './cc-switch-types'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../agent-accounts/managed-account-types'
import { getManagedAccountInlineLabel } from '../agent-accounts/managed-account-display-names'

export function subscriptionAccountId(providerId: string): string | undefined {
  return /^account:[A-Za-z0-9_-]{1,128}$/.test(providerId) ? providerId.slice(8) : undefined
}

export function antigravityGatewayAccountId(providerId: string): string | undefined {
  return /^antigravity-account:[A-Za-z0-9_-]{1,128}$/.test(providerId)
    ? providerId.slice('antigravity-account:'.length)
    : undefined
}

export const antigravityAccountProviderId = (accountId: string): string =>
  `antigravity-account:${accountId}`

export function subscriptionProviders(
  app: CcSwitchApp,
  state: ClaudeRateLimitAccountsState | CodexRateLimitAccountsState
): CcSwitchProvider[] {
  const systemEmail =
    'systemDefault' in state
      ? state.systemDefault?.email
      : 'systemDefaultEmail' in state
        ? state.systemDefaultEmail
        : undefined
  const accounts = state.accounts.filter(
    (account) =>
      ('managedHomeRuntime' in account
        ? account.managedHomeRuntime
        : 'managedAuthRuntime' in account
          ? account.managedAuthRuntime
          : undefined) !== 'wsl'
  )
  return [
    {
      id: 'account:system',
      name: systemEmail ?? (app === 'codex' ? 'ChatGPT' : 'Claude'),
      current: state.activeAccountId === null,
      authentication: 'official',
      models: [],
      subscription: true
    },
    ...accounts.map((account): CcSwitchProvider => ({
      id: `account:${account.id}`,
      name: getManagedAccountInlineLabel(account),
      current: account.id === state.activeAccountId,
      authentication: 'official',
      models: [],
      subscription: true
    }))
  ]
}

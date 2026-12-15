import type { AntigravityAccountState } from '../../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { AgentSessionModelCatalogResult } from '../../../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'

export const ANTIGRAVITY_ACCOUNT_PREFIX = 'antigravity-account:'

export function antigravityModelsFromCatalog(
  result: AgentSessionModelCatalogResult | undefined
): AgentSessionModelOption[] {
  if (!result || result.origin === 'unknown') {
    return []
  }
  return result.models
}

export function antigravityAccountIdFromProviderId(providerId?: string): string | undefined {
  if (!providerId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX)) {
    return undefined
  }
  const id = providerId.slice(ANTIGRAVITY_ACCOUNT_PREFIX.length)
  return id && id !== 'current' ? id : undefined
}

export function optimisticAntigravitySelection(
  current: AntigravityAccountState,
  accountId: string
): AntigravityAccountState {
  const target = current.accounts.find((entry) => entry.id === accountId)
  return {
    ...current,
    selectedAccountId: accountId,
    activeAccountId: accountId,
    currentAccount: target
      ? {
          email: target.email,
          subject: target.subject,
          avatarUrl: target.avatarUrl,
          authMethod: target.authMethod,
          identityKnown: Boolean(target.email || target.subject)
        }
      : null
  }
}

export function buildAntigravityProviders(state: AntigravityAccountState | null): {
  providers: CcSwitchProvider[]
  nativeAccount?: CcSwitchNativeAccount
} {
  if (!state) {
    return { providers: [] }
  }
  const activeId = state.selectedAccountId ?? state.activeAccountId
  const providers: CcSwitchProvider[] = state.accounts.map((account) => ({
    id: `${ANTIGRAVITY_ACCOUNT_PREFIX}${account.id}`,
    name: account.email?.trim() || account.subject?.trim() || 'Google Account',
    ...(account.avatarUrl !== undefined ? { avatarUrl: account.avatarUrl } : {}),
    ...(account.planType !== undefined ? { planType: account.planType } : {}),
    current: account.id === activeId,
    authentication: 'official',
    subscription: true,
    models: []
  }))
  const current = state.currentAccount
  if (providers.length === 0 && current && (current.email || current.subject)) {
    providers.push({
      id: `${ANTIGRAVITY_ACCOUNT_PREFIX}current`,
      name: current.email?.trim() || current.subject?.trim() || 'Google Account',
      ...(current.avatarUrl !== undefined ? { avatarUrl: current.avatarUrl } : {}),
      ...(current.planType !== undefined ? { planType: current.planType } : {}),
      current: true,
      authentication: 'official',
      subscription: true,
      models: []
    })
  }
  const nativeAccount: CcSwitchNativeAccount | undefined = state.chatAgySignedOut
    ? { kind: 'signed-out', source: 'next-turn' }
    : current
      ? current.email
        ? { kind: 'account', email: current.email, source: 'next-turn' }
        : current.authMethod === 'api-key'
          ? { kind: 'api-key', source: 'next-turn' }
          : { kind: 'unknown', source: 'next-turn' }
      : undefined
  return { providers, nativeAccount }
}

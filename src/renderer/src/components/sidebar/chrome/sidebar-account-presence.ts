import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

export const SIDEBAR_ADD_ACCOUNT_PROVIDERS = [
  'claude',
  'codex',
  'antigravity',
  'opencode-go',
  'minimax',
  'grok',
  'cursor',
  'zcode'
] as const satisfies readonly ProviderRateLimits['provider'][]

type AccountPresenceSettings = Pick<
  GlobalSettings,
  'codexManagedAccounts' | 'claudeManagedAccounts' | 'opencodeSessionCookie'
>

type AccountPresenceRateLimits = Partial<
  Pick<
    RateLimitState,
    | 'opencodeGoApiKeyConfigured'
    | 'minimaxCookieConfigured'
    | 'minimaxApiKeyConfigured'
    | 'grokAuthConfigured'
    | 'cursorAuthConfigured'
    | 'zcodePlanApiKeyConfigured'
  >
>

export type AccountPresenceInput = {
  settings: AccountPresenceSettings | null | undefined
  rateLimits?: AccountPresenceRateLimits | null
  antigravityAccounts?: AntigravityAccountState | null
}

/** Whether the user has added at least one account for a provider (saved or configured). */
export function providerHasAddedAccounts(
  provider: ProviderRateLimits['provider'],
  { settings, rateLimits, antigravityAccounts }: AccountPresenceInput
): boolean {
  switch (provider) {
    case 'codex':
      return (settings?.codexManagedAccounts?.length ?? 0) > 0
    case 'claude':
      return (settings?.claudeManagedAccounts?.length ?? 0) > 0
    case 'antigravity':
      return (antigravityAccounts?.accounts?.length ?? 0) > 0
    case 'opencode-go':
      return (
        Boolean(settings?.opencodeSessionCookie?.trim()) ||
        rateLimits?.opencodeGoApiKeyConfigured === true
      )
    case 'minimax':
      return (
        rateLimits?.minimaxCookieConfigured === true || rateLimits?.minimaxApiKeyConfigured === true
      )
    case 'grok':
      return rateLimits?.grokAuthConfigured === true
    case 'cursor':
      return rateLimits?.cursorAuthConfigured === true
    case 'zcode':
      return rateLimits?.zcodePlanApiKeyConfigured === true
    case 'kimi':
    case 'muse':
      return false
  }
}

export function filterProvidersWithAddedAccounts<T extends Pick<ProviderRateLimits, 'provider'>>(
  providers: readonly T[],
  input: AccountPresenceInput
): T[] {
  return providers.filter((provider) => providerHasAddedAccounts(provider.provider, input))
}

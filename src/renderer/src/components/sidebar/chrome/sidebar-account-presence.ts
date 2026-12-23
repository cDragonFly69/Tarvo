import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { isProviderConfigured } from '@/components/status-bar/composition/status-bar-provider-visibility'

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
> & {
  /** Optional so older callers that only know Claude/Codex still type-check. */
  grokManagedAccounts?: GlobalSettings['grokManagedAccounts']
}

type AccountPresenceRateLimits = Partial<
  Pick<
    RateLimitState,
    | 'claude'
    | 'codex'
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

// Signed-out system defaults settle as 'unavailable' (Codex) or missing-credentials; placeholders describe another host.
function hasSignedInSystemDefaultAccount(snapshot: ProviderRateLimits | null | undefined): boolean {
  if (!isProviderConfigured(snapshot) || snapshot.status === 'idle') {
    return false
  }
  const metadata = snapshot.usageMetadata
  if (metadata?.ownerNotSetUp !== undefined || metadata?.unverifiableOwner === true) {
    return false
  }
  return metadata?.failureKind !== 'missing-credentials'
}

/** Whether the user has at least one account for a provider (managed, signed-in system default, saved, or configured). */
export function providerHasAddedAccounts(
  provider: ProviderRateLimits['provider'],
  { settings, rateLimits, antigravityAccounts }: AccountPresenceInput
): boolean {
  switch (provider) {
    case 'codex':
      return (
        (settings?.codexManagedAccounts?.length ?? 0) > 0 ||
        hasSignedInSystemDefaultAccount(rateLimits?.codex)
      )
    case 'claude':
      return (
        (settings?.claudeManagedAccounts?.length ?? 0) > 0 ||
        hasSignedInSystemDefaultAccount(rateLimits?.claude)
      )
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
      return (
        (settings?.grokManagedAccounts?.length ?? 0) > 0 || rateLimits?.grokAuthConfigured === true
      )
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

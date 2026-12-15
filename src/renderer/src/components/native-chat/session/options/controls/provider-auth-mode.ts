import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  antigravityGatewayAccountId,
  subscriptionAccountId
} from '../../../../../../../shared/cc-switch/cc-switch-subscriptions'

type ProviderAuthShape = Pick<CcSwitchProvider, 'id' | 'subscription' | 'authentication'> & {
  current?: boolean
}

/** Providers backed by a signed-in account (managed accounts, official logins, Antigravity gateway accounts). */
export function isProviderAccountAuth(provider: ProviderAuthShape | undefined | null): boolean {
  if (!provider) {
    return false
  }
  return Boolean(
    provider.subscription ||
    provider.authentication === 'official' ||
    subscriptionAccountId(provider.id) !== undefined ||
    antigravityGatewayAccountId(provider.id) !== undefined
  )
}

/** True only for direct API-key providers, never for an account-backed provider with stale API metadata. */
export function isProviderApiAuth(provider: ProviderAuthShape | undefined | null): boolean {
  return Boolean(provider && !isProviderAccountAuth(provider) && provider.authentication === 'api')
}

/**
 * Keep an account-logged-in native session off an API provider's display metadata when Rust fell
 * back to a global CC Switch default before the account catalog was ready.
 */
export function selectSessionDisplayProviderId(args: {
  explicitRouteProviderId?: string
  effectiveProviderId?: string
  providers: readonly ProviderAuthShape[]
  nativeAccountKind?: string
}): string | undefined {
  const { explicitRouteProviderId, effectiveProviderId, providers, nativeAccountKind } = args
  if (explicitRouteProviderId) {
    return explicitRouteProviderId
  }
  if (nativeAccountKind === 'account' && effectiveProviderId) {
    const effective = providers.find((provider) => provider.id === effectiveProviderId)
    if (isProviderApiAuth(effective)) {
      return (
        providers.find((provider) => provider.current && isProviderAccountAuth(provider))?.id ??
        providers.find(isProviderAccountAuth)?.id
      )
    }
  }
  return effectiveProviderId
}

export function resolveSessionProviderDisplay(args: {
  routeProviderId?: string
  effectiveProviderId?: string
  antigravityActiveProviderId?: string
  currentClientApp?: string
  providers: readonly CcSwitchProvider[]
  antigravityProviders: readonly CcSwitchProvider[]
  nativeAccountKind?: string
}): {
  activeProviderId?: string
  effectiveProviderId?: string
  provider?: CcSwitchProvider
  apiProviderRoute: boolean
  accountProvider: boolean
} {
  const {
    routeProviderId,
    effectiveProviderId,
    antigravityActiveProviderId,
    currentClientApp,
    providers,
    antigravityProviders,
    nativeAccountKind
  } = args
  const activeProviderId =
    routeProviderId ??
    (currentClientApp === 'antigravity' ? antigravityActiveProviderId : undefined)
  const resolvedProviderId =
    currentClientApp === 'antigravity'
      ? activeProviderId
      : selectSessionDisplayProviderId({
          explicitRouteProviderId: routeProviderId,
          effectiveProviderId: activeProviderId ?? effectiveProviderId,
          providers,
          nativeAccountKind
        })
  const provider =
    providers.find((entry) => entry.id === resolvedProviderId) ??
    antigravityProviders.find((entry) => entry.id === resolvedProviderId)
  return {
    activeProviderId,
    effectiveProviderId: resolvedProviderId,
    provider,
    apiProviderRoute: Boolean(routeProviderId && isProviderApiAuth(provider)),
    accountProvider: isProviderAccountAuth(provider)
  }
}

import type {
  CcSwitchProvider,
  CcSwitchSelection
} from '../../../../../../../shared/cc-switch/cc-switch-types'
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

/** A direct CLI browse has no provider row. Name that client instead of the open chat's provider. */
export function browsedSourceLabel(args: {
  sourceBrowse: { app: string } | null
  browsedProviderName?: string
  selectedClient?: string
  providerLabel?: string
  fallback: string
}): string {
  if (args.browsedProviderName) {
    return args.browsedProviderName
  }
  if (args.sourceBrowse) {
    const app = args.selectedClient ?? args.sourceBrowse.app
    if (app === 'grok') {
      return 'Grok'
    }
    if (app === 'dsh') {
      return 'DeepSeek Harness'
    }
  }
  return args.providerLabel ?? args.fallback
}

/** True only for direct API-key providers, never for an account-backed provider with stale API metadata. */
export function isProviderApiAuth(provider: ProviderAuthShape | undefined | null): boolean {
  return Boolean(provider && !isProviderAccountAuth(provider) && provider.authentication === 'api')
}

function resolveFoldedSystemDisplayProviderId(
  candidateId: string | undefined,
  providers: readonly ProviderAuthShape[]
): string | undefined {
  if (
    candidateId !== 'account:system' ||
    providers.some((provider) => provider.id === 'account:system')
  ) {
    return candidateId
  }
  const folded = providers.find(
    (provider) =>
      provider.current && (provider.subscription === true || provider.id.startsWith('account:'))
  )
  return folded?.id ?? candidateId
}

/** Catalogs arrive independently. Never borrow the other auth mode's default while loading. */
export function selectSessionDisplayProviderId(args: {
  explicitRouteProviderId?: string
  effectiveProviderId?: string
  effectiveAuthentication?: CcSwitchProvider['authentication']
  providers: readonly ProviderAuthShape[]
  nativeAccountKind?: string
  nativeAccountId?: string
}): string | undefined {
  const { explicitRouteProviderId, effectiveProviderId, providers, nativeAccountKind } = args
  if (explicitRouteProviderId) {
    return explicitRouteProviderId
  }
  const effective = effectiveProviderId
    ? (providers.find((provider) => provider.id === effectiveProviderId) ?? {
        id: effectiveProviderId,
        authentication: args.effectiveAuthentication
      })
    : undefined
  if (nativeAccountKind === 'api-key' && (!effective || isProviderAccountAuth(effective))) {
    return providers.find((provider) => provider.current && isProviderApiAuth(provider))?.id
  }
  if (nativeAccountKind === 'account' && args.nativeAccountId) {
    return resolveFoldedSystemDisplayProviderId(`account:${args.nativeAccountId}`, providers)
  }
  if (nativeAccountKind === 'account' && isProviderApiAuth(effective)) {
    return providers.find((provider) => provider.current && isProviderAccountAuth(provider))?.id
  }
  return resolveFoldedSystemDisplayProviderId(effectiveProviderId, providers)
}

export function resolveSessionProviderDisplay(args: {
  selection: CcSwitchSelection | null
  antigravityActiveProviderId?: string
  currentClientApp?: string
  providers: readonly CcSwitchProvider[]
  antigravityProviders?: readonly CcSwitchProvider[]
}): {
  activeProviderId?: string
  effectiveProviderId?: string
  currentProviderId?: string
  provider?: CcSwitchProvider
  providerLabel?: string
  apiProvider: boolean
} {
  const {
    selection,
    antigravityActiveProviderId,
    currentClientApp,
    providers,
    antigravityProviders
  } = args
  const routeProviderId = selection?.route?.providerId
  const effective = selection?.effectiveRoute
  const native = routeProviderId ? undefined : selection?.nativeAccount
  // The chat's own account while it is still saved, else the one the host has selected.
  const ownAntigravityId =
    effective?.providerId &&
    antigravityGatewayAccountId(effective.providerId) &&
    (!antigravityProviders?.length ||
      antigravityProviders.some((entry) => entry.id === effective.providerId))
      ? effective.providerId
      : undefined
  const activeProviderId =
    routeProviderId ??
    (currentClientApp === 'antigravity'
      ? (ownAntigravityId ?? antigravityActiveProviderId)
      : undefined)
  const resolvedProviderId =
    currentClientApp === 'antigravity'
      ? activeProviderId
      : selectSessionDisplayProviderId({
          explicitRouteProviderId: routeProviderId,
          effectiveProviderId: effective?.providerId,
          effectiveAuthentication: effective?.authentication,
          providers,
          nativeAccountKind: native?.kind,
          nativeAccountId: native?.accountId
        })
  const provider =
    providers.find((entry) => entry.id === resolvedProviderId) ??
    antigravityProviders?.find((entry) => entry.id === resolvedProviderId)
  const matchingRoute =
    effective?.providerId === resolvedProviderId &&
    (resolvedProviderId || native?.kind !== 'api-key') &&
    (currentClientApp !== 'antigravity' || routeProviderId)
      ? effective
      : undefined
  const apiProvider =
    native?.kind === 'api-key' ||
    isProviderApiAuth(
      provider ??
        (resolvedProviderId
          ? { id: resolvedProviderId, authentication: matchingRoute?.authentication }
          : undefined)
    )
  const nativeLabel = native?.kind === 'account' ? (native.displayName ?? native.email) : undefined
  return {
    activeProviderId,
    effectiveProviderId: resolvedProviderId,
    currentProviderId: activeProviderId ?? resolvedProviderId,
    provider,
    providerLabel: provider?.name ?? matchingRoute?.providerLabel ?? nativeLabel,
    apiProvider
  }
}

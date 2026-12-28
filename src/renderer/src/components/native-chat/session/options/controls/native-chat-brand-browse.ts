import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatSourceBrowse } from './NativeChatModelSources'
import {
  clientModelBrand,
  nativeChatModelBrand,
  providerMatchesBrand,
  type NativeChatModelBrand
} from './native-chat-model-brand'
import {
  ANTIGRAVITY_ACCOUNT_PREFIX,
  type ModelRouteClientApp
} from './use-antigravity-provider-sources'
import { grokCliInstalledNow } from './grok-switcher-catalog'

export function resolveBrandBrowseTarget(input: {
  canSwitchDraft?: boolean
  brand: NativeChatModelBrand
  currentClient?: ModelRouteClientApp
  currentBrand: NativeChatModelBrand
  primaryApp: CcSwitchApp
  alternateApp: CcSwitchApp
  browse: NativeChatSourceBrowse | null
  routeProviderId?: string
  activeProviders: readonly CcSwitchProvider[]
  alternateProviders: readonly CcSwitchProvider[]
  antigravityProviders: readonly CcSwitchProvider[]
  mergedAntigravityProviders: readonly CcSwitchProvider[]
  antigravityActiveProviderId?: string
  antigravityModels: readonly { id: string; label?: string }[]
  dshProviders?: readonly CcSwitchProvider[]
}): NativeChatSourceBrowse | null {
  const {
    brand,
    currentClient,
    currentBrand,
    primaryApp,
    alternateApp,
    browse,
    routeProviderId,
    activeProviders,
    alternateProviders,
    antigravityProviders,
    mergedAntigravityProviders,
    antigravityActiveProviderId,
    antigravityModels
  } = input
  const dshProviders = input.dshProviders ?? []
  // Blank drafts route brand icons to each brand's native CLI instead of staying on a shared API catalog.
  if (input.canSwitchDraft) {
    if (brand === 'xai' && grokCliInstalledNow()) {
      return { app: 'grok', brand }
    }
    if (brand === 'google') {
      const providerId =
        currentClient === 'antigravity' ? routeProviderId : antigravityActiveProviderId
      return {
        app: 'antigravity',
        brand,
        providerId:
          providerId ?? mergedAntigravityProviders.find((entry) => !entry.unavailableReason)?.id
      }
    }
    if (brand === 'openai' || brand === 'anthropic') {
      const app = brand === 'openai' ? 'codex' : 'claude'
      const pool = app === primaryApp ? activeProviders : alternateProviders
      const matches = pool.filter(
        (entry) => !entry.unavailableReason && providerMatchesBrand(entry, brand)
      )
      const preferred =
        matches.find(
          (entry) =>
            entry.id ===
            (browse?.app === app
              ? browse.providerId
              : currentClient === app
                ? routeProviderId
                : undefined)
        ) ??
        matches.find((entry) => entry.current) ??
        matches[0]
      return { app, brand, providerId: preferred?.id }
    }
  }
  const configuredGrokProvider = [
    ...activeProviders,
    ...alternateProviders,
    ...antigravityProviders,
    ...mergedAntigravityProviders
  ].some((entry) => providerMatchesBrand(entry, 'xai'))
  if (brand === 'xai' && grokCliInstalledNow() && !configuredGrokProvider) {
    return { app: 'grok', brand: 'xai' }
  }
  if (brand === 'deepseek') {
    const usable = dshProviders.filter(
      (entry) => !entry.unavailableReason && entry.models.length > 0
    )
    if (usable.length > 0) {
      const preferred =
        (browse?.app === 'dsh'
          ? usable.find((entry) => entry.id === browse.providerId)
          : undefined) ??
        usable.find((entry) => entry.id === routeProviderId) ??
        usable.find((entry) => entry.current) ??
        usable.find((entry) => entry.models.some((model) => model.reasoningLevels.length > 0)) ??
        usable[0]
      return { app: 'dsh', providerId: preferred?.id, brand: 'deepseek' }
    }
  }
  const antigravityCarriesBrand =
    antigravityProviders.length > 0 &&
    (brand === 'google' ||
      antigravityModels.some((entry) => nativeChatModelBrand(entry.id, entry.label) === brand))
  const activeRouteProviderId = browse?.providerId ?? routeProviderId
  const currentAntigravityProvider =
    currentClient === 'antigravity'
      ? mergedAntigravityProviders.find((entry) => entry.id === activeRouteProviderId)
      : undefined
  if (
    currentAntigravityProvider &&
    (brand === currentBrand || providerMatchesBrand(currentAntigravityProvider, brand))
  ) {
    return { app: 'antigravity', providerId: currentAntigravityProvider.id, brand }
  }
  if (activeRouteProviderId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX) && antigravityCarriesBrand) {
    return {
      app: currentClient === 'claude' || currentClient === 'codex' ? currentClient : 'antigravity',
      providerId: activeRouteProviderId,
      brand
    }
  }
  if (brand === 'google' && mergedAntigravityProviders.length > 0) {
    const preferredId =
      browse?.app === 'antigravity'
        ? browse.providerId
        : currentClient === 'antigravity'
          ? (routeProviderId ?? antigravityActiveProviderId)
          : (antigravityActiveProviderId ?? mergedAntigravityProviders[0]?.id)
    return {
      app: currentClient === 'codex' ? 'codex' : 'antigravity',
      providerId: preferredId,
      brand: 'google'
    }
  }
  const currentProviderId =
    browse && browse.app === primaryApp ? browse.providerId : routeProviderId
  const currentProvider = activeProviders.find((entry) => entry.id === currentProviderId)
  if (currentProvider && providerMatchesBrand(currentProvider, brand)) {
    return { app: primaryApp, providerId: currentProvider.id, brand }
  }
  const browsedAlternateProvider =
    browse && browse.app === alternateApp
      ? alternateProviders.find((entry) => entry.id === browse.providerId)
      : undefined
  if (browsedAlternateProvider && providerMatchesBrand(browsedAlternateProvider, brand)) {
    return { app: alternateApp, providerId: browsedAlternateProvider.id, brand }
  }
  const primaryMatch = activeProviders.find((entry) => providerMatchesBrand(entry, brand))
  if (primaryMatch) {
    return { app: primaryApp, providerId: primaryMatch.id, brand }
  }
  const alternateMatch = alternateProviders.find((entry) => providerMatchesBrand(entry, brand))
  if (alternateMatch) {
    return { app: alternateApp, providerId: alternateMatch.id, brand }
  }
  if (antigravityCarriesBrand) {
    return {
      app: currentClient === 'claude' || currentClient === 'codex' ? currentClient : 'antigravity',
      providerId: antigravityActiveProviderId ?? antigravityProviders[0]?.id,
      brand
    }
  }
  if (!currentClient && brand === currentBrand) {
    return null
  }
  const fallbackApp: CcSwitchApp =
    brand === clientModelBrand(alternateApp) ? alternateApp : primaryApp
  return {
    app: fallbackApp,
    providerId: fallbackApp === primaryApp ? currentProviderId : undefined,
    brand
  }
}

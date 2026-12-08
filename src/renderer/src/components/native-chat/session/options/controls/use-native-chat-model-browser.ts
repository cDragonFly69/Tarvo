import { useEffect, useMemo, useState } from 'react'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { useOfficialModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
import type { NativeChatSourceBrowse } from './NativeChatModelSources'
import {
  clientModelBrand,
  nativeChatModelBrand,
  type NativeChatModelBrand
} from './native-chat-model-brand'
import {
  antigravityAccountIdFromProviderId,
  useAntigravityProviderSources,
  type ModelRouteClientApp
} from './use-antigravity-provider-sources'

function providerMatchesBrand(provider: CcSwitchProvider, brand: NativeChatModelBrand): boolean {
  if (nativeChatModelBrand(provider.name) === brand) {
    return true
  }
  return provider.models.some((model) => nativeChatModelBrand(model.id, model.label) === brand)
}

function collectConfiguredBrands(input: {
  currentApp?: ModelRouteClientApp
  currentModel?: string
  providers: readonly CcSwitchProvider[]
  alternateApp: CcSwitchApp
  alternateProviders: readonly CcSwitchProvider[]
  antigravityProviders: readonly CcSwitchProvider[]
}): Set<NativeChatModelBrand> {
  const brands = new Set<NativeChatModelBrand>()
  if (input.currentApp) {
    brands.add(clientModelBrand(input.currentApp))
  }
  if (input.currentModel) {
    const modelBrand = nativeChatModelBrand(input.currentModel)
    if (modelBrand !== 'other') {
      brands.add(modelBrand)
    }
  }
  if (input.alternateProviders.length > 0) {
    brands.add(clientModelBrand(input.alternateApp))
  }
  if (input.antigravityProviders.length > 0) {
    brands.add('google')
  }
  for (const provider of [...input.providers, ...input.alternateProviders]) {
    const nameBrand = nativeChatModelBrand(provider.name)
    if (nameBrand !== 'other') {
      brands.add(nameBrand)
    }
    for (const model of provider.models) {
      const modelBrand = nativeChatModelBrand(model.id, model.label)
      if (modelBrand !== 'other') {
        brands.add(modelBrand)
      }
    }
  }
  return brands
}

export function useNativeChatModelBrowser(
  control: NativeChatCcSwitchControl,
  open: boolean,
  currentModel?: string
) {
  const [browse, setBrowse] = useState<NativeChatSourceBrowse | null>(null)
  const currentClient = control.currentClientApp ?? control.app
  const selectedClient = browse?.app ?? currentClient
  const browsingCurrent = selectedClient === currentClient
  const alternateApp: CcSwitchApp = control.app === 'claude' ? 'codex' : 'claude'
  const alternateCatalog = useCcSwitchProviders(open ? alternateApp : undefined)
  const needsCodexCatalog = !control.app
  const codexCatalog = useCcSwitchProviders(needsCodexCatalog && open ? 'codex' : undefined)
  const antigravityCatalog = useAntigravityProviderSources(open)
  const activeProviders = needsCodexCatalog ? codexCatalog.providers : control.providers
  const availableBrands = useMemo(
    () =>
      collectConfiguredBrands({
        currentApp: currentClient,
        currentModel,
        providers: activeProviders,
        alternateApp,
        alternateProviders: alternateCatalog.providers,
        antigravityProviders: antigravityCatalog.providers
      }),
    [
      currentClient,
      currentModel,
      activeProviders,
      alternateApp,
      alternateCatalog.providers,
      antigravityCatalog.providers
    ]
  )
  const currentBrand = nativeChatModelBrand(currentModel)
  const catalogApp: CcSwitchApp | undefined =
    selectedClient === 'antigravity' || selectedClient === 'dsh' ? undefined : selectedClient
  const catalog = useOfficialModelCatalog(
    catalogApp,
    browse?.brand ??
      (currentBrand === 'other' && selectedClient ? clientModelBrand(selectedClient) : currentBrand)
  )
  const { reload } = catalog
  useEffect(() => {
    if (open) {
      reload()
    }
  }, [open, reload])
  const browseBrand = (brand: NativeChatModelBrand) => {
    const primaryApp: CcSwitchApp = control.app ?? 'codex'
    const currentProviderId =
      browse && browse.app === primaryApp ? browse.providerId : control.selection?.route?.providerId
    const currentProvider = activeProviders.find((entry) => entry.id === currentProviderId)
    if (currentProvider && providerMatchesBrand(currentProvider, brand)) {
      setBrowse({ app: primaryApp, providerId: currentProvider.id, brand })
      return
    }
    const browsedAlternateProvider =
      browse && browse.app === alternateApp
        ? alternateCatalog.providers.find((entry) => entry.id === browse.providerId)
        : undefined
    if (browsedAlternateProvider && providerMatchesBrand(browsedAlternateProvider, brand)) {
      setBrowse({ app: alternateApp, providerId: browsedAlternateProvider.id, brand })
      return
    }
    if (
      brand === 'google' &&
      antigravityCatalog.providers.length > 0 &&
      (browse?.app === 'antigravity' || (!browse && currentClient === 'antigravity'))
    ) {
      setBrowse({
        app: 'antigravity',
        providerId:
          browse?.app === 'antigravity' ? browse.providerId : antigravityCatalog.activeProviderId,
        brand: 'google'
      })
      return
    }
    const primaryMatch = activeProviders.find((entry) => providerMatchesBrand(entry, brand))
    if (primaryMatch) {
      setBrowse({ app: primaryApp, providerId: primaryMatch.id, brand })
      return
    }
    const alternateMatch = alternateCatalog.providers.find((entry) =>
      providerMatchesBrand(entry, brand)
    )
    if (alternateMatch) {
      setBrowse({ app: alternateApp, providerId: alternateMatch.id, brand })
      return
    }
    if (brand === 'google' && antigravityCatalog.providers.length > 0) {
      setBrowse({
        app: 'antigravity',
        providerId: antigravityCatalog.activeProviderId,
        brand: 'google'
      })
      return
    }
    if (!currentClient && brand === currentBrand) {
      setBrowse(null)
      return
    }
    const fallbackApp: CcSwitchApp =
      brand === clientModelBrand(alternateApp) ? alternateApp : primaryApp
    setBrowse({
      app: fallbackApp,
      providerId: fallbackApp === primaryApp ? currentProviderId : undefined,
      brand
    })
  }
  const selectSource = async (
    target: NativeChatSourceBrowse,
    routeFor: (model: string, provider: CcSwitchProvider, app: CcSwitchApp) => CcSwitchRoute
  ) => {
    if (target.app === 'antigravity') {
      if (currentClient === 'antigravity') {
        setBrowse(null)
        void antigravityCatalog.selectAccount(target.providerId).catch(() => undefined)
        return true
      }
      setBrowse({ ...target, brand: 'google' })
      return false
    }
    if (target.app === 'dsh') {
      if (currentClient === 'dsh') {
        setBrowse(null)
        return true
      }
      setBrowse({ ...target, brand: 'deepseek' })
      return false
    }
    if (target.app === control.app && control.selection?.canChange) {
      const provider = control.providers.find((entry) => entry.id === target.providerId)
      // When switching to a provider whose configured catalog excludes the current model (or when no model is picked yet), pick its configured model.
      const nextModel =
        provider && provider.models.length > 0
          ? currentModel && provider.models.some((entry) => entry.id === currentModel)
            ? currentModel
            : (provider.models.find((entry) => entry.configured)?.id ?? provider.models[0]?.id)
          : currentModel
      if (nextModel) {
        setBrowse(null)
        void control
          .select(
            provider ? routeFor(nextModel, provider, target.app) : null,
            provider ? undefined : nextModel
          )
          .catch(() => undefined)
        return true
      }
    }
    setBrowse(target)
    return false
  }
  const startSelectedChat = async (
    value: string,
    supplier: CcSwitchProvider | undefined,
    routeFor: (
      model: string,
      provider: CcSwitchProvider,
      app: CcSwitchApp,
      requestedEffort?: string
    ) => CcSwitchRoute,
    effort?: string
  ) => {
    if (!selectedClient) {
      return
    }
    const isAgy = selectedClient === 'antigravity'
    const isDirectClient = isAgy || selectedClient === 'dsh'
    const agyId = isAgy
      ? antigravityAccountIdFromProviderId(
          supplier?.id ?? browse?.providerId ?? antigravityCatalog.activeProviderId
        )
      : undefined
    await control.startChat(
      selectedClient,
      supplier && !isDirectClient ? routeFor(value, supplier, selectedClient, effort) : null,
      value,
      agyId,
      effort
    )
  }
  const selectedSource =
    selectedClient === 'antigravity'
      ? antigravityCatalog
      : selectedClient === 'codex' && needsCodexCatalog
        ? codexCatalog
        : alternateCatalog
  const providers =
    selectedClient === 'antigravity'
      ? antigravityCatalog.providers
      : selectedClient === 'dsh'
        ? []
        : selectedClient === 'codex' && needsCodexCatalog
          ? codexCatalog.providers
          : selectedClient === control.app
            ? control.providers
            : alternateCatalog.providers
  return {
    browse,
    setBrowse,
    selectedClient,
    browsingCurrent,
    alternateCatalog,
    codexCatalog,
    antigravityCatalog,
    selectedSource,
    catalog,
    providers,
    availableBrands,
    browseBrand,
    selectSource,
    startSelectedChat
  }
}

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
  collectConfiguredBrands,
  nativeChatModelBrand,
  type NativeChatModelBrand
} from './native-chat-model-brand'
import { resolveBrandBrowseTarget } from './native-chat-brand-browse'
import {
  antigravityAccountIdFromProviderId,
  ANTIGRAVITY_ACCOUNT_PREFIX,
  useAntigravityProviderSources
} from './use-antigravity-provider-sources'

export function useNativeChatModelBrowser(
  control: NativeChatCcSwitchControl,
  open: boolean,
  currentModel?: string,
  onAntigravityAccountSelected?: () => void
) {
  const [browse, setBrowse] = useState<NativeChatSourceBrowse | null>(null)
  const currentClient = control.currentClientApp ?? control.app
  const selectedClient = browse?.app ?? currentClient
  const browsingCurrent = selectedClient === currentClient
  const alternateApp: CcSwitchApp = control.app === 'claude' ? 'codex' : 'claude'
  const alternateCatalog = useCcSwitchProviders(open ? alternateApp : undefined)
  const needsCodexCatalog = control.app !== 'codex' && alternateApp !== 'codex'
  const codexCatalog = useCcSwitchProviders(needsCodexCatalog && open ? 'codex' : undefined)
  const needsAntigravityCcSwitchCatalog = control.app !== 'antigravity'
  const antigravityCcSwitchCatalog = useCcSwitchProviders(
    needsAntigravityCcSwitchCatalog && open ? 'antigravity' : undefined
  )
  const needsAntigravityAccounts =
    open ||
    currentClient === 'antigravity' ||
    Boolean(control.selection?.route?.providerId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX))
  const antigravityCatalog = useAntigravityProviderSources(needsAntigravityAccounts, open)
  const antigravityCcsProviders =
    control.app === 'antigravity' ? control.providers : antigravityCcSwitchCatalog.providers
  const mergedAntigravityProviders = useMemo(
    () => [...antigravityCatalog.providers, ...antigravityCcsProviders],
    [antigravityCatalog.providers, antigravityCcsProviders]
  )
  const mergedAntigravityCatalog = useMemo(
    () => ({
      ...antigravityCatalog,
      providers: mergedAntigravityProviders,
      error: antigravityCatalog.error ?? antigravityCcSwitchCatalog.error,
      refresh: (forceModels = true) => {
        antigravityCatalog.refresh(forceModels)
        if (needsAntigravityCcSwitchCatalog) {
          antigravityCcSwitchCatalog.refresh()
        }
      }
    }),
    [
      antigravityCatalog,
      antigravityCcSwitchCatalog,
      mergedAntigravityProviders,
      needsAntigravityCcSwitchCatalog
    ]
  )
  const activeProviders = needsCodexCatalog ? codexCatalog.providers : control.providers
  const availableBrands = useMemo(
    () =>
      collectConfiguredBrands({
        currentApp: currentClient,
        currentModel,
        providers: activeProviders,
        alternateApp,
        alternateProviders: alternateCatalog.providers,
        antigravityProviders: mergedAntigravityProviders,
        antigravityModels: antigravityCatalog.modelCatalog.models
      }),
    [
      currentClient,
      currentModel,
      activeProviders,
      alternateApp,
      alternateCatalog.providers,
      mergedAntigravityProviders,
      antigravityCatalog.modelCatalog.models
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
    const primaryApp: CcSwitchApp =
      control.app === 'claude' || control.app === 'codex' ? control.app : 'codex'
    setBrowse(
      resolveBrandBrowseTarget({
        brand,
        currentClient,
        currentBrand,
        primaryApp,
        alternateApp,
        browse,
        routeProviderId: control.selection?.route?.providerId,
        activeProviders,
        alternateProviders: alternateCatalog.providers,
        antigravityProviders: antigravityCatalog.providers,
        mergedAntigravityProviders,
        antigravityActiveProviderId: antigravityCatalog.activeProviderId,
        antigravityModels: antigravityCatalog.modelCatalog.models
      })
    )
  }
  const selectSource = async (
    target: NativeChatSourceBrowse,
    routeFor: (model: string, provider: CcSwitchProvider, app: CcSwitchApp) => CcSwitchRoute
  ) => {
    if (target.app === 'antigravity') {
      const ccsProvider = antigravityCcsProviders.find((entry) => entry.id === target.providerId)
      if (currentClient === 'antigravity') {
        if (ccsProvider) {
          if (control.selection?.canChange) {
            const nextModel =
              ccsProvider.models.length > 0
                ? currentModel && ccsProvider.models.some((entry) => entry.id === currentModel)
                  ? currentModel
                  : (ccsProvider.models.find((entry) => entry.configured)?.id ??
                    ccsProvider.models[0]?.id)
                : currentModel
            if (nextModel) {
              setBrowse(null)
              void control
                .select(routeFor(nextModel, ccsProvider, 'antigravity'))
                .catch(() => undefined)
              return true
            }
          }
          setBrowse({ ...target, brand: 'google' })
          return false
        }
        setBrowse(null)
        if (control.selection?.route && control.selection.canChange) {
          void control.select(null).catch(() => undefined)
        }
        void antigravityCatalog
          .selectAccount(target.providerId)
          .then(() => {
            onAntigravityAccountSelected?.()
          })
          .catch(() => undefined)
        return true
      }
      if (
        (currentClient === 'claude' || currentClient === 'codex') &&
        target.providerId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX)
      ) {
        const agyProvider = antigravityCatalog.providers.find(
          (entry) => entry.id === target.providerId
        )
        if (agyProvider && currentModel && control.selection?.canChange) {
          setBrowse(null)
          void control
            .select(routeFor(currentModel, agyProvider, currentClient))
            .catch(() => undefined)
          return true
        }
        setBrowse({
          app: currentClient,
          providerId: target.providerId,
          brand: currentClient === 'claude' ? 'anthropic' : 'google'
        })
        return false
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
    const isDirectOnly = selectedClient === 'dsh'
    const isAgyCcs = Boolean(isAgy && supplier && supplier.authentication === 'api')
    const agyId =
      isAgy && !isAgyCcs
        ? antigravityAccountIdFromProviderId(
            supplier?.id ?? browse?.providerId ?? antigravityCatalog.activeProviderId
          )
        : undefined
    await control.startChat(
      selectedClient,
      supplier && !isDirectOnly && (!isAgy || isAgyCcs)
        ? routeFor(value, supplier, selectedClient, effort)
        : null,
      value,
      agyId,
      effort
    )
  }
  const selectedSource =
    selectedClient === 'antigravity'
      ? mergedAntigravityCatalog
      : selectedClient === 'codex' && needsCodexCatalog
        ? codexCatalog
        : alternateCatalog
  const providers = useMemo(() => {
    const baseProviders =
      selectedClient === 'antigravity'
        ? mergedAntigravityProviders
        : selectedClient === 'dsh'
          ? []
          : selectedClient === 'codex' && needsCodexCatalog
            ? codexCatalog.providers
            : selectedClient === control.app
              ? control.providers
              : alternateCatalog.providers
    return selectedClient === 'claude' || selectedClient === 'codex'
      ? [...baseProviders, ...antigravityCatalog.providers]
      : baseProviders
  }, [
    selectedClient,
    mergedAntigravityProviders,
    needsCodexCatalog,
    codexCatalog.providers,
    control.app,
    control.providers,
    alternateCatalog.providers,
    antigravityCatalog.providers
  ])
  return {
    browse,
    setBrowse,
    selectedClient,
    browsingCurrent,
    alternateCatalog,
    codexCatalog,
    antigravityCatalog: mergedAntigravityCatalog,
    selectedSource,
    catalog,
    providers,
    availableBrands,
    browseBrand,
    selectSource,
    startSelectedChat
  }
}

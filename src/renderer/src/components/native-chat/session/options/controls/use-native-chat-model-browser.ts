import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  launchBrowsedModel,
  switchCompatibleModelSource,
  type ModelRouteBuilder
} from './model-source-selection'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { useOfficialModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import type {
  CcSwitchApp,
  CcSwitchProvider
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
  ANTIGRAVITY_ACCOUNT_PREFIX,
  useAntigravityProviderSources
} from './use-antigravity-provider-sources'

export function useNativeChatModelBrowser(
  control: NativeChatCcSwitchControl,
  open: boolean,
  currentModel?: string,
  onRelist?: () => void
) {
  const [browse, setBrowse] = useState<NativeChatSourceBrowse | null>(null)
  const t = useTranslate()
  const currentClient = control.currentClientApp ?? control.app
  const routeId = control.selection?.route?.providerId
  const codexAccount =
    currentClient === 'codex' &&
    (!routeId || control.providers.some((e) => e.id === routeId && e.authentication === 'official'))
  const relist = useEffectEvent(() => onRelist?.())
  useEffect(() => {
    if (open && codexAccount) {
      relist()
    }
  }, [open, codexAccount, routeId])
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
    Boolean(routeId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX))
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
  const selectedProviderId = browse?.providerId ?? control.selection?.route?.providerId
  const routedAntigravity =
    selectedClient === 'antigravity' &&
    antigravityCcsProviders.some((entry) => entry.id === selectedProviderId)
  const catalogApp: CcSwitchApp | undefined =
    selectedClient === 'dsh' || (selectedClient === 'antigravity' && !routedAntigravity)
      ? undefined
      : selectedClient
  const catalog = useOfficialModelCatalog(
    catalogApp,
    routedAntigravity
      ? 'google'
      : (browse?.brand ??
          (currentBrand === 'other' && selectedClient
            ? clientModelBrand(selectedClient)
            : currentBrand))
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
  const selectSource = async (requested: NativeChatSourceBrowse, routeFor: ModelRouteBuilder) => {
    const currentProviders =
      currentClient === 'antigravity' ? antigravityCcsProviders : control.providers
    const compatibleProvider =
      currentClient && currentClient !== 'dsh' && requested.app === currentClient
        ? currentProviders.find((entry) => entry.id === requested.providerId)
        : undefined
    if (compatibleProvider && currentClient && currentClient !== 'dsh') {
      const switched = await switchCompatibleModelSource(
        control,
        currentClient,
        compatibleProvider,
        currentModel,
        routeFor
      )
      setBrowse(switched ? null : { ...requested, app: currentClient })
      return switched
    }
    const target = requested
    if (target.app === 'antigravity') {
      if (currentClient === 'antigravity') {
        setBrowse(null)
        if (control.selection?.route && control.selection.canChange) {
          void control.select(null).catch(() => undefined)
        }
        void antigravityCatalog
          .selectAccount(target.providerId)
          .then(() => {
            onRelist?.()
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
    if (target.app === currentClient && !target.providerId && control.selection?.canChange) {
      await control.select(null, currentModel)
      setBrowse(null)
      return true
    }
    setBrowse(target)
    return false
  }
  const startSelectedChat = async (
    value: string,
    supplier: CcSwitchProvider | undefined,
    routeFor: ModelRouteBuilder,
    effort?: string
  ) => {
    if (!selectedClient) {
      return
    }
    if (selectedClient !== currentClient && value === currentModel) {
      throw new Error(
        t(
          'modelRoute.sameModelDifferentClient',
          'This provider uses a different CLI. Choose a provider for the current CLI to keep this chat.'
        )
      )
    }
    await launchBrowsedModel(
      control,
      selectedClient,
      value,
      supplier,
      browse?.providerId ?? antigravityCatalog.activeProviderId,
      routeFor,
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
    codexAccount,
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

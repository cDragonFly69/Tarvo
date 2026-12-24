import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  launchBrowsedModel,
  useModelSourceSelection,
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
import { isProviderAccountAuth, resolveSessionProviderDisplay } from './provider-auth-mode'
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
  const { selectCompatible, cancelSelection } = useModelSourceSelection(
    open,
    control,
    currentModel,
    setBrowse
  )
  const t = useTranslate()
  const currentClient = control.currentClientApp ?? control.app
  const routeId = control.selection?.route?.providerId
  const codexAccount =
    currentClient === 'codex' &&
    (routeId
      ? control.providers.some((e) => e.id === routeId && isProviderAccountAuth(e))
      : control.selection?.nativeAccount?.kind !== 'api-key')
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
  const agyCcCatalog = useCcSwitchProviders(
    needsAntigravityCcSwitchCatalog && open ? 'antigravity' : undefined
  )
  const needsAntigravityAccounts =
    open ||
    currentClient === 'antigravity' ||
    Boolean(routeId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX))
  const antigravityCatalog = useAntigravityProviderSources(needsAntigravityAccounts, open)
  const agyCcsProviders = control.app === 'antigravity' ? control.providers : agyCcCatalog.providers
  const mergedAntigravityProviders = useMemo(
    () => [...antigravityCatalog.providers, ...agyCcsProviders],
    [antigravityCatalog.providers, agyCcsProviders]
  )
  const mergedAntigravityCatalog = useMemo(
    () => ({
      ...antigravityCatalog,
      providers: mergedAntigravityProviders,
      error: antigravityCatalog.error ?? agyCcCatalog.error,
      refresh: (forceModels = true) => {
        antigravityCatalog.refresh(forceModels)
        if (needsAntigravityCcSwitchCatalog) {
          agyCcCatalog.refresh()
        }
      }
    }),
    [antigravityCatalog, agyCcCatalog, mergedAntigravityProviders, needsAntigravityCcSwitchCatalog]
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
  const { currentProviderId } = resolveSessionProviderDisplay({
    selection: control.selection,
    antigravityActiveProviderId: antigravityCatalog.activeProviderId,
    currentClientApp: currentClient,
    providers: control.providers,
    antigravityProviders: mergedAntigravityProviders
  })
  const currentBrand = nativeChatModelBrand(currentModel)
  const selectedProviderId = browse?.providerId ?? currentProviderId
  const routedAntigravity =
    selectedClient === 'antigravity' &&
    agyCcsProviders.some((entry) => entry.id === selectedProviderId)
  const catalogApp: CcSwitchApp | undefined =
    selectedClient === 'dsh' ||
    selectedClient === 'grok' ||
    (selectedClient === 'antigravity' && !routedAntigravity)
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
    cancelSelection()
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
        routeProviderId: currentProviderId,
        activeProviders,
        alternateProviders: alternateCatalog.providers,
        antigravityProviders: antigravityCatalog.providers,
        mergedAntigravityProviders,
        antigravityActiveProviderId: antigravityCatalog.activeProviderId,
        antigravityModels: antigravityCatalog.modelCatalog.models
      })
    )
  }
  const sourceCatalogs = {
    currentClient,
    controlApp: control.app,
    controlProviders: control.providers,
    alternateProviders: alternateCatalog.providers,
    codexProviders: codexCatalog.providers,
    needsCodexCatalog,
    antigravityProviders: mergedAntigravityProviders,
    nativeAntigravityProviders: antigravityCatalog.providers
  }
  const selectSource = async (target: NativeChatSourceBrowse, routeFor: ModelRouteBuilder) => {
    cancelSelection()
    const compatible = selectCompatible(
      target,
      routeFor,
      antigravityCatalog.providers,
      sourceCatalogs
    )
    if (compatible) {
      return compatible
    }
    if (target.app === 'antigravity') {
      if (currentClient === 'antigravity') {
        if (control.selection?.route) {
          if (!control.selection.canChange) {
            return false
          }
          const route = control.selection.route
          await control.select(null, route.model, undefined, route.effort)
        }
        setBrowse(null)
        await antigravityCatalog.selectAccount(target.providerId)
        onRelist?.()
        return true
      }
      setBrowse({ ...target, brand: 'google' })
      return false
    }
    if (target.app === 'dsh' || target.app === 'grok') {
      if (currentClient === target.app) {
        setBrowse(null)
        return true
      }
      setBrowse({ ...target, brand: target.app === 'grok' ? 'xai' : 'deepseek' })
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
        : selectedClient === 'dsh' || selectedClient === 'grok'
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
    sourceError: browsingCurrent
      ? (control.error ?? (selectedClient === 'antigravity' ? antigravityCatalog.error : null))
      : selectedSource.error,
    sourceBusy:
      control.busy ||
      (selectedClient === 'antigravity' && antigravityCatalog.switching) ||
      (!browsingCurrent && selectedSource.loading && selectedSource.providers.length === 0),
    catalog,
    providers,
    availableBrands,
    browseBrand,
    selectSource,
    startSelectedChat
  }
}

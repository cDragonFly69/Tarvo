import { useEffect, useState } from 'react'
import { NativeChatToolPicker } from './NativeChatToolPicker'
import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatModelBrowser } from './use-native-chat-model-browser'
import { useNativeChatModelSourceControls } from './use-native-chat-model-source-controls'
import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { nativeChatSessionOptionDisabledReason } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import type { NativeChatOptionPickerRequest } from './native-chat-option-picker-request'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'
import { NativeChatModelPopoverFooter } from './NativeChatReasoningCard'
import { NativeChatSessionOptionPopoverFrame } from './NativeChatSessionOptionPopoverFrame'
import { NativeChatOptionProviderControl } from './NativeChatProviderField'
import type { NativeChatSessionOptionPopoverProps } from './native-chat-session-option-popover-props'
import { useNativeChatPickerFocusReturn } from '../../../composer/focus/native-chat-picker-focus-return'
import { nativeChatPickerAccessibleName } from './NativeChatPickerTrigger'
import { buildNativeChatModelRoute } from './native-chat-route-model-choices'
import {
  selectNativeChatModelOption,
  setNativeChatSessionOption
} from './native-chat-session-option-set'
import { useNativeChatModelEffort } from './use-native-chat-model-effort'
import { modelBrowseEfforts } from './grok-switcher-catalog'
import { useGrokBrowseEffort } from './use-grok-browse-effort'
import { browsedSourceLabel, resolveSessionProviderDisplay } from './provider-auth-mode'
export function NativeChatSessionOptionPopover(
  props: NativeChatSessionOptionPopoverProps
): React.JSX.Element {
  const t = useTranslate()
  const { model, options, pendingIds, ccSwitch } = props
  const [view, setView] = useState<'models' | null>(null)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const route = ccSwitch.selection?.route
  const eff = ccSwitch.selection?.effectiveRoute
  const nativeValue = model.kind.type === 'select' ? model.kind.currentValue : undefined
  const currentModel = route?.model ?? eff?.modelId ?? model.fallbackModel ?? nativeValue
  const browser = useNativeChatModelBrowser(ccSwitch, view !== null, currentModel, () => {
    props.onDemandModels?.(true)
  })
  const sourceBrowse = browser.browse
  const setSourceBrowse = browser.setBrowse
  const { selectedClient, browsingCurrent, antigravityCatalog } = browser
  const currentClientApp = ccSwitch.currentClientApp ?? ccSwitch.app
  const isDirectClient =
    currentClientApp === 'antigravity' || currentClientApp === 'dsh' || currentClientApp === 'grok'
  const canBrowseSources = ccSwitch.available || isDirectClient
  const { currentProviderId, provider, providerLabel, apiProvider } = resolveSessionProviderDisplay(
    {
      selection: ccSwitch.selection,
      antigravityActiveProviderId: antigravityCatalog.activeProviderId,
      currentClientApp,
      providers: ccSwitch.providers,
      antigravityProviders: antigravityCatalog.providers
    }
  )
  const editingCurrentSource =
    browsingCurrent && (!sourceBrowse || sourceBrowse.providerId === currentProviderId)
  const apiProviderRoute = Boolean(route && apiProvider)
  const modelEffort = useNativeChatModelEffort({
    app: ccSwitch.available ? ccSwitch.app : undefined,
    agent: props.agent ?? currentClientApp,
    providerId: apiProviderRoute ? provider?.id : undefined,
    route,
    provider,
    selectedProviderLabel: providerLabel,
    model,
    options,
    selection: ccSwitch.selection,
    currentModel,
    apiProviderRoute,
    editingCurrentSource,
    t
  })
  const { shownOptions, effort, speed, label: modelLabel, trigger, effortValue } = modelEffort
  const close = () => {
    setSourcesOpen(false)
    setView(null)
  }
  const sourceControls = useNativeChatModelSourceControls(ccSwitch, selectedClient, close)
  const canOpenModel =
    Boolean(ccSwitch.localChatId) ||
    sourceControls.canOpenModel(
      ccSwitch.selection,
      model,
      shownOptions.length,
      canBrowseSources,
      pendingIds,
      props.isWorking
    )
  const { refresh } = ccSwitch
  useEffect(() => {
    refresh()
  }, [view, props.isWorking, nativeValue, refresh])
  const [seenRequest, setSeenRequest] = useState<NativeChatOptionPickerRequest | null>(null)
  const [requestedOptionId, setRequestedOptionId] = useState<string | null>(null)
  if (props.request !== seenRequest) {
    setSeenRequest(props.request)
    if (props.request && canOpenModel) {
      setSourceBrowse(null)
      setSourcesOpen(props.request.target === 'providers' && canBrowseSources)
      setView('models')
      setRequestedOptionId(props.request.id === model.id ? null : props.request.id)
    }
  }
  const modelFocus = useNativeChatPickerFocusReturn(props.focusComposer)
  const browsedProvider = sourceBrowse
    ? browser.providers.find((entry) => entry.id === sourceBrowse.providerId)
    : provider
  const sourceLabel = browsedSourceLabel({
    sourceBrowse,
    browsedProviderName: browsedProvider?.name,
    selectedClient,
    providerLabel,
    fallback: t('modelRoute.nativeSource', 'Client configuration')
  })
  const grokEffort = useGrokBrowseEffort({ currentClientApp, effortValue })
  const sourceName = nativeChatPickerAccessibleName(
    t('modelRoute.sources', 'API providers and subscriptions'),
    sourceLabel,
    t
  )
  const modelName = nativeChatPickerAccessibleName(
    t('components.native-chat.composer.model', 'Model'),
    modelEffort.summary,
    t
  )
  const modelReason = nativeChatSessionOptionDisabledReason(model.disabledReason, say)
  const optionsReason =
    shownOptions.length > 0 && shownOptions.every((option) => !option.settable)
      ? nativeChatSessionOptionDisabledReason(shownOptions[0]?.disabledReason, say)
      : null
  const set = (descriptor: SessionOptionDescriptor, value: SessionOptionValue): void =>
    setNativeChatSessionOption({
      descriptor,
      value,
      pendingIds,
      modelFocus,
      route,
      select: ccSwitch.select,
      onSet: props.onSet
    })
  const act = (descriptor: SessionOptionDescriptor): void => {
    if (pendingIds.has(descriptor.id)) {
      return
    }
    if (descriptor.action?.type !== 'agent-picker') {
      modelFocus.notePick()
    }
    close()
    props.onAction(descriptor)
  }
  const routeFor = (v: string, s: CcSwitchProvider, app: CcSwitchApp, nextEffort?: string) =>
    buildNativeChatModelRoute({
      modelId: v,
      provider: s,
      app,
      descriptor: model,
      options,
      catalogModels: browser.catalog.models,
      nextEffort,
      currentEffort: app === currentClientApp ? effortValue : undefined,
      defaultEffort: app === currentClientApp ? ccSwitch.selection?.defaultEffort : undefined
    })
  const onOpenChange = (next: boolean): void => {
    if (next) {
      setSourceBrowse(null)
      if (!browser.codexAccount && (!ccSwitch.available || isDirectClient)) {
        props.onDemandModels?.(false)
      }
    }
    setSourcesOpen(false)
    setView(next ? 'models' : null)
  }
  const refreshSources = (forceModels = true) => {
    ccSwitch.refresh()
    browser.alternateCatalog.refresh()
    browser.codexCatalog.refresh()
    antigravityCatalog.refresh(forceModels)
    browser.dshCatalog.refresh()
    if (forceModels && (isDirectClient || browser.codexAccount)) {
      props.onDemandModels?.(true)
    }
  }
  const modelList = model.kind.type === 'select' && !model.action
  const { canChangeCurrentOptions, footerReadOnlyReason } = sourceControls.readOnlyState(
    ccSwitch.selection,
    currentProviderId,
    model.settable,
    editingCurrentSource,
    provider?.unavailableReason,
    sourceControls.routeReason,
    modelReason
  )
  const providerField =
    canBrowseSources && currentClientApp ? (
      <NativeChatOptionProviderControl
        {...{
          control: ccSwitch,
          alternate: browser.alternateCatalog,
          codex: browser.codexCatalog,
          antigravity: antigravityCatalog,
          currentApp: currentClientApp,
          selectedClient,
          currentModel,
          modelLabel,
          displayedProvider: browsedProvider,
          sourceLabel,
          accessibleName: sourceName,
          sourceBrowse,
          reason: sourceControls.routeReason,
          open: sourcesOpen,
          onRefresh: refreshSources,
          onManageAccount: sourceControls.manageAccount,
          dshProviders: browser.dshProviders
        }}
        onOpenChange={(next) => {
          setSourcesOpen(next)
          if (next) {
            refreshSources(false)
          }
        }}
        onBrowse={async (target) => {
          setRequestedOptionId(null)
          const switched = await browser.selectSource(target, routeFor)
          setSourcesOpen(false)
          if (switched && target.app !== currentClientApp && ccSwitch.localChatId) {
            close()
          }
        }}
      />
    ) : undefined
  const reasoningCard = (
    <NativeChatModelPopoverFooter
      leading={providerField}
      editingCurrentSource={editingCurrentSource}
      effort={effort}
      speed={speed}
      pendingEffort={
        selectedClient === 'grok'
          ? grokEffort.launchEffort(currentModel ?? 'grok-4.7')
          : grokEffort.pendingEffort
      }
      browsedEfforts={modelBrowseEfforts(
        selectedClient,
        currentModel,
        antigravityCatalog.modelCatalog.models
      )}
      modelList={modelList}
      shownOptions={shownOptions}
      pendingIds={pendingIds}
      busy={ccSwitch.busy}
      modelId={model.id}
      providerUnavailable={Boolean(provider?.unavailableReason)}
      disabledReason={footerReadOnlyReason}
      error={browser.sourceError ?? optionsReason}
      availabilityMessage={modelEffort.message}
      onRefreshCatalog={
        modelEffort.catalog.error && modelEffort.message ? modelEffort.catalog.refresh : undefined
      }
      onPendingEffort={grokEffort.choosePendingEffort}
      onSet={set}
      onAction={act}
    />
  )
  const handleStartChat =
    canBrowseSources && selectedClient
      ? async (value: string, supplier?: CcSwitchProvider) => {
          await browser.startSelectedChat(
            value,
            supplier,
            routeFor,
            selectedClient === 'grok'
              ? grokEffort.launchEffort(value)
              : (grokEffort.chosenPendingEffort ?? grokEffort.pendingEffort)
          )
          close()
        }
      : undefined
  const handleSelectModel = (value: string, supplier?: CcSwitchProvider, sourceOnly?: boolean) =>
    selectNativeChatModelOption({
      value,
      supplier,
      sourceOnly,
      currentModel,
      picked: trigger.picked,
      route,
      model,
      ccSwitch,
      routeFor,
      effort: effortValue,
      pendingEffort: grokEffort.chosenPendingEffort,
      onPickModel: props.onPickModel,
      notePick: modelFocus.notePick
    })
  const modelPicker = (
    <NativeChatModelRoutePicker
      surface="models"
      app={selectedClient}
      catalog={
        selectedClient === 'codex' || selectedClient === 'claude' ? browser.catalog : undefined
      }
      antigravityModels={antigravityCatalog.modelCatalog}
      browse={sourceBrowse}
      availableBrands={canBrowseSources ? browser.availableBrands : undefined}
      onBrowseBrand={canBrowseSources ? browser.browseBrand : undefined}
      onManageAccount={
        selectedClient && sourceControls.manageAccount
          ? () => sourceControls.manageAccount?.(selectedClient)
          : undefined
      }
      onBrowseSources={canBrowseSources && selectedClient ? () => setSourcesOpen(true) : undefined}
      client={
        canBrowseSources && currentClientApp && selectedClient
          ? { current: currentClientApp, value: selectedClient }
          : undefined
      }
      choices={browsingCurrent && model.kind.type === 'select' ? model.kind.choices : []}
      currentValue={browsingCurrent ? currentModel : undefined}
      currentProvider={browsingCurrent ? currentProviderId : undefined}
      providers={browser.providers}
      dshProviders={browser.dshProviders}
      canUseNative={route ? ccSwitch.selection?.canChange === true : model.settable}
      canChangeRoute={ccSwitch.selection?.canChange === true}
      canChangeCurrentRouteOptions={canChangeCurrentOptions}
      nativeReadOnlyReason={modelReason}
      readOnlyReason={ccSwitch.available ? sourceControls.routeReason : modelReason}
      sourceError={browser.sourceError}
      onRefresh={canBrowseSources ? refreshSources : () => props.onDemandModels?.(true)}
      busy={pendingIds.has(model.id) || browser.sourceBusy}
      onStartChat={handleStartChat}
      onSelect={handleSelectModel}
      cliUpdate={props.cliUpdate}
      footer={reasoningCard}
      footerReadOnlyReason={footerReadOnlyReason}
    />
  )
  return (
    <NativeChatSessionOptionPopoverFrame
      open={view === 'models'}
      canOpen={canOpenModel}
      onOpenChange={onOpenChange}
      currentModel={currentModel}
      modelLabel={modelLabel}
      agent={props.agent ?? currentClientApp}
      trigger={trigger}
      modelName={modelName}
      modelReason={modelReason}
      model={model}
      shownOptions={shownOptions}
      triggerRef={modelFocus.triggerRef}
      onInteractOutside={modelFocus.onInteractOutside}
      onCloseAutoFocus={modelFocus.onCloseAutoFocus}
      sourcesOpen={sourcesOpen}
      requestedOptionId={requestedOptionId}
      clearRequestedOption={() => setRequestedOptionId(null)}
      modelList={modelList}
      toolPicker={
        ccSwitch.localChatId && props.agent ? (
          <NativeChatToolPicker
            sessionId={ccSwitch.localChatId}
            agent={props.agent}
            onDone={close}
          />
        ) : null
      }
      modelPicker={modelPicker}
      reasoningCard={reasoningCard}
      pendingModel={pendingIds.has(model.id)}
      onAction={() => act(model)}
    />
  )
}

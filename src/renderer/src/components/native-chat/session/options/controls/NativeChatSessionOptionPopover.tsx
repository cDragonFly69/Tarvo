import { useEffect, useState } from 'react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useNativeChatModelBrowser } from './use-native-chat-model-browser'
import { useNativeChatModelSourceControls } from './use-native-chat-model-source-controls'
import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  sessionOptionDispatchUnconfirmed,
  type SessionOptionDescriptor,
  type SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatSessionOptionActionLabel,
  nativeChatSessionOptionDisabledReason
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import type { NativeChatOptionPickerRequest } from './native-chat-option-picker-request'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'
import { NativeChatModelIcon } from './NativeChatModelIcon'
import { agentModelBrand } from './native-chat-model-brand'
import { NativeChatModelPopoverFooter } from './NativeChatReasoningCard'
import { NativeChatOptionProviderControl } from './NativeChatProviderField'
import type { NativeChatSessionOptionPopoverProps } from './native-chat-session-option-popover-props'
import { useNativeChatPickerFocusReturn } from '../../../composer/focus/native-chat-picker-focus-return'
import { NativeChatSessionOptionActionContent } from './NativeChatSessionOptionActionContent'
import {
  NativeChatPickerTrigger,
  focusNativeChatPicker,
  nativeChatPickerAccessibleName,
  preventModelSearchEscape
} from './NativeChatPickerTrigger'
import { nativeChatModelRoute } from './native-chat-route-model-choices'
import {
  selectNativeChatModelOption,
  setNativeChatSessionOption
} from './native-chat-session-option-set'
import { useNativeChatModelEffort } from './use-native-chat-model-effort'

export function NativeChatSessionOptionPopover(
  props: NativeChatSessionOptionPopoverProps
): React.JSX.Element {
  const t = useTranslate()
  const { model, options, pendingIds, ccSwitch } = props
  const [view, setView] = useState<'models' | null>(null)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [pendingEffort, setPendingEffort] = useState<string>('medium')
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
  const isDirectClient = currentClientApp === 'antigravity' || currentClientApp === 'dsh'
  const canBrowseSources = ccSwitch.available || isDirectClient
  const editingCurrentSource =
    browsingCurrent && (!sourceBrowse || sourceBrowse.providerId === route?.providerId)
  const effectiveProviderId = route?.providerId ?? eff?.providerId
  const provider =
    ccSwitch.providers.find((e) => e.id === effectiveProviderId) ??
    antigravityCatalog.providers.find((e) => e.id === effectiveProviderId)
  const activeAntigravity =
    antigravityCatalog.providers.find((e) => e.current) ?? antigravityCatalog.providers[0]
  const antigravityAccountLabel =
    currentClientApp === 'antigravity' ? activeAntigravity?.name : undefined
  const apiProviderRoute = Boolean(route && provider?.authentication === 'api')
  const modelEffort = useNativeChatModelEffort({
    app: ccSwitch.available ? ccSwitch.app : undefined,
    agent: props.agent ?? currentClientApp,
    antigravityAccountLabel,
    providerId: apiProviderRoute ? provider?.id : undefined,
    route,
    provider,
    model,
    options,
    selection: ccSwitch.selection,
    currentModel,
    apiProviderRoute,
    editingCurrentSource,
    t
  })
  const { shownOptions, effort, speed, label: modelLabel, trigger } = modelEffort
  const canOpenModel =
    Boolean(route || ccSwitch.selection?.canChange || shownOptions.length || canBrowseSources) ||
    (model.settable &&
      !pendingIds.has(model.id) &&
      (!props.isWorking || model.transport === 'agent-session'))
  const close = () => {
    setSourcesOpen(false)
    setView(null)
  }
  const sourceControls = useNativeChatModelSourceControls(ccSwitch, selectedClient, (open) => {
    if (!open) {
      close()
    }
  })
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
    : currentClientApp === 'antigravity'
      ? (provider ?? activeAntigravity)
      : provider
  const sourceLabel =
    browsedProvider?.name ??
    eff?.providerLabel ??
    t('modelRoute.nativeSource', 'Client configuration')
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
  const routeFor = (v: string, s: CcSwitchProvider, app: CcSwitchApp, nextEffort?: string) => {
    const applied =
      browsingCurrent && effort?.valueSource === 'applied' ? effort.kind.currentValue : undefined
    const official =
      s.authentication === 'official' ? browser.catalog.models.find((e) => e.id === v) : undefined
    return nativeChatModelRoute(v, s, app, model, options, nextEffort ?? applied, official)
  }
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
    if (forceModels && (isDirectClient || browser.codexAccount)) {
      props.onDemandModels?.(true)
    }
  }
  const modelList = model.kind.type === 'select' && !model.action
  const canChangeCurrentOptions = Boolean(
    route && (ccSwitch.selection?.canChange || ccSwitch.selection?.canChangeOptions)
  )
  const footerReadOnlyReason = !editingCurrentSource
    ? null
    : (provider?.unavailableReason ??
      (route ? (canChangeCurrentOptions ? null : sourceControls.routeReason) : modelReason))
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
          sourceLabel,
          accessibleName: sourceName,
          sourceBrowse,
          reason: sourceControls.routeReason,
          open: sourcesOpen,
          onRefresh: refreshSources,
          onManageAccount: sourceControls.manageAccount
        }}
        onOpenChange={(next) => {
          setSourcesOpen(next)
          if (next) {
            refreshSources(false)
          }
        }}
        onBrowse={async (target) => {
          setRequestedOptionId(null)
          await browser.selectSource(target, routeFor)
          setSourcesOpen(false)
        }}
      />
    ) : undefined
  const reasoningCard = (
    <NativeChatModelPopoverFooter
      leading={providerField}
      editingCurrentSource={editingCurrentSource}
      effort={effort}
      speed={speed}
      pendingEffort={pendingEffort}
      browsedEfforts={
        selectedClient === 'antigravity'
          ? antigravityCatalog.modelCatalog.models
              .find((m) => m.efforts.length > 0)
              ?.efforts.map((c) => c.value)
          : undefined
      }
      modelList={modelList}
      shownOptions={shownOptions}
      pendingIds={pendingIds}
      busy={ccSwitch.busy}
      modelId={model.id}
      providerUnavailable={Boolean(provider?.unavailableReason)}
      disabledReason={footerReadOnlyReason}
      error={ccSwitch.error ?? optionsReason}
      availabilityMessage={modelEffort.message}
      onRefreshCatalog={
        modelEffort.catalog.error && modelEffort.message ? modelEffort.catalog.refresh : undefined
      }
      onPendingEffort={setPendingEffort}
      onSet={set}
      onAction={act}
    />
  )
  const handleStartChat =
    canBrowseSources && selectedClient
      ? async (value: string, supplier?: CcSwitchProvider) => {
          await browser.startSelectedChat(value, supplier, routeFor, pendingEffort)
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
      onPickModel: props.onPickModel,
      notePick: modelFocus.notePick
    })
  const activeProviderId =
    route?.providerId ??
    (currentClientApp === 'antigravity' ? antigravityCatalog.activeProviderId : undefined)
  const sourceBusy =
    !browsingCurrent &&
    browser.selectedSource.loading &&
    browser.selectedSource.providers.length === 0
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
      currentProvider={browsingCurrent ? activeProviderId : undefined}
      providers={browser.providers}
      canUseNative={route ? ccSwitch.selection?.canChange === true : model.settable}
      canChangeRoute={ccSwitch.selection?.canChange === true}
      canChangeCurrentRouteOptions={canChangeCurrentOptions}
      nativeReadOnlyReason={modelReason}
      readOnlyReason={ccSwitch.available ? sourceControls.routeReason : modelReason}
      sourceError={browsingCurrent ? ccSwitch.error : browser.selectedSource.error}
      onRefresh={canBrowseSources ? refreshSources : () => props.onDemandModels?.(true)}
      busy={pendingIds.has(model.id) || ccSwitch.busy || sourceBusy}
      onStartChat={handleStartChat}
      onSelect={handleSelectModel}
      cliUpdate={props.cliUpdate}
      footer={reasoningCard}
      footerReadOnlyReason={footerReadOnlyReason}
    />
  )
  return (
    <Popover open={view === 'models'} onOpenChange={(next) => onOpenChange(next && canOpenModel)}>
      <NativeChatPickerTrigger
        icon={
          <NativeChatModelIcon
            model={currentModel}
            label={modelLabel}
            fallbackBrand={agentModelBrand(props.agent ?? currentClientApp)}
            size={16}
          />
        }
        label={modelLabel}
        model={trigger}
        tooltipLabel={modelName}
        accessibleName={modelName}
        disabled={!canOpenModel}
        disabledReason={modelReason}
        dispatched={
          sessionOptionDispatchUnconfirmed(model) ||
          shownOptions.some(sessionOptionDispatchUnconfirmed)
        }
        triggerRef={modelFocus.triggerRef}
        onOpen={() => onOpenChange(true)}
      />
      <PopoverContent
        tone="model-picker"
        align="center"
        side="bottom"
        sideOffset={10}
        collisionPadding={8}
        className={cn(
          'flex max-h-(--radix-popover-content-available-height) w-[min(32rem,calc(100vw-1.5rem))] max-w-(--radix-popover-content-available-width) flex-col overflow-hidden',
          modelList && 'h-[28rem]'
        )}
        onEscapeKeyDown={preventModelSearchEscape}
        onOpenAutoFocus={(event) => {
          void (sourcesOpen
            ? event.preventDefault()
            : focusNativeChatPicker(event, requestedOptionId))
          setRequestedOptionId(null)
        }}
        onInteractOutside={(event) => {
          if (
            sourcesOpen ||
            (event.target instanceof Element && event.target.closest('[data-source-picker]'))
          ) {
            event.preventDefault()
            return
          }
          modelFocus.onInteractOutside(event)
        }}
        onCloseAutoFocus={modelFocus.onCloseAutoFocus}
      >
        {modelList ? (
          modelPicker
        ) : (
          <NativeChatSessionOptionActionContent
            model={model}
            modelReason={modelReason}
            busy={pendingIds.has(model.id)}
            actionLabel={nativeChatSessionOptionActionLabel(model, say)}
            onAction={() => act(model)}
          >
            {reasoningCard}
          </NativeChatSessionOptionActionContent>
        )}
      </PopoverContent>
    </Popover>
  )
}

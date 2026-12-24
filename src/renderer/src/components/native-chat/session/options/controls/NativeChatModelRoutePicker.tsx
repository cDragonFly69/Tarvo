import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { resolveProviderSourceRateLimits } from './provider-source-account-quota'
import { cn } from '@/lib/class-names'
import type { SessionOptionSelectChoice } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatModelRoutePickerProps } from './native-chat-model-route-picker-props'
import { resolveOfficialModelReasoningLevels } from '../../../../../../../shared/cc-switch/official-model-reasoning-levels'
import { NativeChatModelCombobox } from './NativeChatModelCombobox'
import {
  nativeChatModelBrand,
  clientModelBrand,
  MODEL_BRAND_ORDER,
  type NativeChatModelBrand
} from './native-chat-model-brand'
import { NativeChatModelSourceList } from './NativeChatModelSourceList'
import { antigravityGatewayAccountId } from '../../../../../../../shared/cc-switch/cc-switch-subscriptions'
import {
  useCcSwitchModelCatalog,
  useOfficialModelCatalog
} from '@/hooks/use-cc-switch-model-catalog'
import { NativeChatModelRouteSidebar } from './NativeChatModelRouteSidebar'
import { NativeChatModelRouteStatus } from './NativeChatModelRouteStatus'
import { NativeChatModelCatalogState } from './NativeChatModelCatalogState'
import { providerSuppliesOwnModels, resolveModelChoices } from './native-chat-model-choices'
import { isProviderAccountAuth, isProviderApiAuth } from './provider-auth-mode'
import {
  grokSwitcherModelChoices,
  selectGrokCliInstalled,
  useGrokSwitcherCatalog
} from './grok-switcher-catalog'

export function NativeChatModelRoutePicker(
  props: NativeChatModelRoutePickerProps
): React.JSX.Element {
  const t = useTranslate()
  const surface = props.surface ?? 'combined'
  const rateLimits = useAppStore((state) => (surface === 'combined' ? state.rateLimits : null))
  const grokCliInstalled = useAppStore(selectGrokCliInstalled)
  const grokCatalog = useGrokSwitcherCatalog(props.app === 'grok' || grokCliInstalled)
  const settings = useAppStore((state) => (surface === 'combined' ? state.settings : null))
  const app = props.client?.value ?? props.app
  const initialBrand = nativeChatModelBrand(props.currentValue)
  const [brand, setBrand] = useState<NativeChatModelBrand>(
    props.browse?.brand ??
      (initialBrand !== 'other' ? initialBrand : app ? clientModelBrand(app) : 'other')
  )
  const catalogBrand = props.browse?.brand ?? brand
  const [chosenProviderId, setChosenProviderId] = useState<string | null | undefined>(
    props.browse ? (props.browse.providerId ?? null) : undefined
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const currentClient = props.client ? props.client.value === props.client.current : !props.browse
  const suppliers = props.providers
  const providerId = props.browse
    ? (props.browse.providerId ?? undefined)
    : chosenProviderId === null
      ? undefined
      : (chosenProviderId ?? props.currentProvider)
  const provider = props.providers.find((entry) => entry.id === providerId)
  const codexAccount =
    app === 'codex' &&
    currentClient &&
    catalogBrand === 'openai' &&
    providerId === props.currentProvider &&
    (!providerId ||
      (provider !== undefined &&
        isProviderAccountAuth(provider) &&
        !provider.models.length &&
        !antigravityGatewayAccountId(provider.id)))
  const accountChoices = codexAccount ? props.choices.filter((choice) => !choice.unlisted) : []
  const usesNativeCatalog = !app || app === 'dsh' || app === 'grok' || accountChoices.length > 0
  const isAntigravitySubscription = Boolean(
    provider && antigravityGatewayAccountId(provider.id) !== undefined
  )
  const usesAntigravityCatalog =
    (app === 'antigravity' && !isProviderApiAuth(provider)) || isAntigravitySubscription
  const providerApi =
    provider !== undefined &&
    isProviderApiAuth(provider) &&
    (app === 'antigravity' || !provider.models.length) &&
    provider.id.startsWith('ccs-')
  const providerCatalog = useCcSwitchModelCatalog(
    providerApi && app !== 'dsh' && app !== 'grok' ? app : undefined,
    providerApi ? provider : undefined
  )
  const ownCatalogApp: CcSwitchApp | undefined =
    usesAntigravityCatalog || app === 'dsh' || app === 'grok' ? undefined : app
  const ownCatalog = useOfficialModelCatalog(
    props.catalog || usesAntigravityCatalog || providerApi ? undefined : ownCatalogApp,
    catalogBrand
  )
  const remoteCatalog = providerApi ? providerCatalog : (props.catalog ?? ownCatalog)
  const refreshModels = () => {
    props.onRefresh?.()
    if (usesAntigravityCatalog) {
      props.antigravityModels?.refresh()
    } else if (!usesNativeCatalog) {
      remoteCatalog.refresh()
    }
  }
  const antigravityChoices: SessionOptionSelectChoice[] =
    provider?.subscription && !provider.current
      ? provider.models.map((entry) => ({ value: entry.id, label: entry.label }))
      : !props.antigravityModels && app === 'antigravity'
        ? [...props.choices]
        : (props.antigravityModels?.models.map((entry) => ({
            value: entry.id,
            label: entry.label,
            description: entry.description
          })) ?? [])
  // 模型与提供商解耦：provider 自带 models 就用它，见 native-chat-model-choices.ts。
  const modelProvider =
    providerApi && provider && remoteCatalog.models.length
      ? {
          ...provider,
          models: [
            ...provider.models,
            ...remoteCatalog.models.filter(
              (model) => !provider.models.some((entry) => entry.id === model.id)
            )
          ]
        }
      : provider
  const providerHasOwnModels = providerSuppliesOwnModels(modelProvider)
  const resolvedChoices = resolveModelChoices({
    usesAntigravityCatalog,
    antigravityChoices,
    usesNativeCatalog,
    nativeChoices: codexAccount ? accountChoices : props.choices,
    provider: modelProvider,
    officialChoices: remoteCatalog.models.map((entry) => ({ value: entry.id, label: entry.label }))
  })
  const choices = grokSwitcherModelChoices({
    app,
    grokCliInstalled,
    resolved: resolvedChoices,
    grokChoices: grokCatalog.choices
  })
  const catalogLoading = usesAntigravityCatalog
    ? Boolean(props.antigravityModels?.loading && antigravityChoices.length === 0)
    : usesNativeCatalog || providerHasOwnModels
      ? false
      : Boolean(remoteCatalog.loading && remoteCatalog.models.length === 0)
  const catalogError = usesAntigravityCatalog
    ? (props.antigravityModels?.error ?? null)
    : usesNativeCatalog || providerHasOwnModels
      ? null
      : providerApi
        ? providerCatalog.error
          ? 'network'
          : null
        : (props.catalog ?? ownCatalog).error
  const catalogState =
    catalogLoading || catalogError || (!usesNativeCatalog && choices.length === 0) ? (
      <NativeChatModelCatalogState
        loading={catalogLoading}
        error={catalogError}
        onRetry={refreshModels}
        cached={choices.length > 0}
      />
    ) : null
  const selected = providerId === undefined || provider !== undefined
  const requiresNewChat = !currentClient
  const unavailableReason = provider?.unavailableReason
  const sameCurrentProvider = Boolean(provider && provider.id === props.currentProvider)
  const canSelect = requiresNewChat
    ? Boolean(props.onStartChat)
    : isAntigravitySubscription && app !== 'antigravity'
      ? props.canChangeRoute || (sameCurrentProvider && props.canChangeCurrentRouteOptions === true)
      : usesAntigravityCatalog
        ? props.canUseNative
        : provider
          ? props.canChangeRoute ||
            (sameCurrentProvider && props.canChangeCurrentRouteOptions === true)
          : props.canUseNative
  const busy = saving || props.busy
  const reason = requiresNewChat
    ? t('modelRoute.newChatUnavailable', 'A new chat cannot be started from this model menu.')
    : provider || props.currentProvider
      ? (props.readOnlyReason ??
        t('modelRoute.routeUnavailable', 'This chat cannot change its model source.'))
      : (props.nativeReadOnlyReason ??
        props.readOnlyReason ??
        t('modelRoute.modelUnavailable', 'Models cannot be changed in this chat.'))
  const readOnlyReason = unavailableReason ?? (!canSelect ? reason : null)
  const save = (model: string, startChat: boolean): void => {
    setSaving(true)
    setError(null)
    void Promise.resolve()
      .then(() =>
        startChat ? props.onStartChat!(model, provider) : props.onSelect(model, provider)
      )
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => setSaving(false))
  }
  const chooseSource = (next?: CcSwitchProvider): void => {
    if (busy) {
      return
    }
    setChosenProviderId(next?.id ?? null)
    setError(null)
    if (!currentClient || !props.canChangeRoute || next?.unavailableReason) {
      return
    }
    const models = next?.models.length ? next.models : next?.catalogSnapshot?.models
    const current = props.currentValue
    const model =
      models?.length && !models.some((entry) => entry.id === current)
        ? (models.find((entry) => entry.configured) ?? models[0])?.id
        : (current ?? props.choices[0]?.value)
    if (!model) {
      return
    }
    setSaving(true)
    void props
      .onSelect(model, next, true)
      .catch((cause: unknown) => {
        setChosenProviderId(undefined)
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => setSaving(false))
  }
  const choose = (model: string): void => {
    const current =
      currentClient && providerId === props.currentProvider && model === props.currentValue
    if (!selected || busy || (!current && (!canSelect || unavailableReason))) {
      return
    }
    setError(null)
    save(model, requiresNewChat)
  }

  return (
    <div data-model-route-picker="" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        className={cn(
          'flex min-h-0 flex-1 overflow-hidden',
          surface === 'models'
            ? 'max-h-(--radix-popover-content-available-height)'
            : 'divide-x divide-border max-[560px]:flex-col max-[560px]:divide-x-0 max-[560px]:divide-y'
        )}
        aria-label={t('modelRoute.catalogLabel', 'Models and API providers')}
      >
        {surface === 'combined' && (
          <>
            <div
              data-model-picker-col="brands"
              className="flex min-h-0 shrink-0 max-[560px]:hidden"
            >
              <NativeChatModelRouteSidebar
                available={new Set(MODEL_BRAND_ORDER)}
                brand={catalogBrand}
                busy={busy}
                onBrand={(next) => {
                  if (next !== 'all') {
                    setBrand(next)
                  }
                  setError(null)
                }}
              />
            </div>
            <div
              data-model-picker-col="sources"
              data-model-source-scroll=""
              className="flex min-h-0 w-[clamp(288px,40vw,420px)] max-w-[420px] min-w-[288px] shrink flex-col overflow-y-auto overscroll-contain p-2 scrollbar-sleek max-[560px]:h-auto max-[560px]:max-h-[60%] max-[560px]:w-full max-[560px]:min-w-0 max-[560px]:max-w-none"
            >
              <NativeChatModelSourceList
                compact
                app={app}
                rateLimitsFor={
                  app
                    ? (source) =>
                        resolveProviderSourceRateLimits({
                          app,
                          provider: source,
                          rateLimits,
                          settings
                        })
                    : undefined
                }
                onRetryRefresh={refreshModels}
                heading={t('modelRoute.sources', 'API providers and subscriptions')}
                providers={suppliers}
                showNative
                nativeAccount={props.nativeAccount}
                onManageAccount={props.onManageAccount}
                currentId={currentClient ? props.currentProvider : null}
                selectedId={providerId}
                disabled={busy}
                onChoose={chooseSource}
              />
              {suppliers.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  {t('modelRoute.noSupplier', 'No API provider is configured')}
                </p>
              )}
            </div>
          </>
        )}
        <div
          data-model-picker-col="models"
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          {codexAccount && !usesNativeCatalog && choices.length > 0 && (
            <p role="status" className="shrink-0 px-3 py-2 text-xs text-muted-foreground">
              {t(
                'modelRoute.unverifiedAccount',
                'Codex has not confirmed which models this account can use.'
              )}
            </p>
          )}
          {catalogState && surface !== 'models' ? (
            <div className="shrink-0 px-3 py-2 text-xs text-muted-foreground">{catalogState}</div>
          ) : null}
          {selected ? (
            <NativeChatModelCombobox
              brandBrowser={
                surface === 'models'
                  ? {
                      onBrowseSources: props.onBrowseSources,
                      onAddProvider: props.onManageAccount,
                      onBrowseBrand: (next) => {
                        setBrand(next)
                        props.onBrowseBrand?.(next)
                      },
                      availableBrands:
                        props.availableBrands ?? (app ? new Set(MODEL_BRAND_ORDER) : undefined),
                      emptyState: catalogState,
                      sourceBrand: catalogBrand,
                      initialBrand: catalogBrand,
                      actions: props.railFooter,
                      onRefresh: refreshModels,
                      refreshing: catalogLoading,
                      showAllChoices:
                        usesAntigravityCatalog || providerHasOwnModels || codexAccount,
                      reasoning: new Set(
                        accountChoices.length
                          ? accountChoices
                              .filter((choice) => choice.listedEfforts?.length)
                              .map((choice) => choice.value)
                          : usesAntigravityCatalog
                            ? (props.antigravityModels?.models
                                .filter((entry) => entry.efforts.length > 0)
                                .map((entry) => entry.id) ?? [])
                            : remoteCatalog.models
                                .filter(
                                  (entry) =>
                                    entry.reasoningLevels.length > 0 ||
                                    (!entry.reasoningUnavailable &&
                                      (resolveOfficialModelReasoningLevels(entry.id)?.levels
                                        .length ?? 0) > 0)
                                )
                                .map((entry) => entry.id)
                      )
                    }
                  : undefined
              }
              footer={props.footer}
              choices={choices}
              heading={t('modelRoute.officialCatalog', 'Official model catalog')}
              fillHeight
              density="default"
              currentValue={
                currentClient &&
                (providerId === props.currentProvider ||
                  (usesAntigravityCatalog && app === 'antigravity'))
                  ? props.currentValue
                  : undefined
              }
              readOnly={busy || !canSelect || Boolean(unavailableReason)}
              readOnlyReason={readOnlyReason === props.footerReadOnlyReason ? null : readOnlyReason}
              busy={busy}
              onSelect={(model) => void choose(model)}
              cliUpdate={usesNativeCatalog && !provider ? props.cliUpdate : undefined}
              allowCustomModel
            />
          ) : (
            <p className="px-3 py-4 text-xs text-muted-foreground">
              {t('modelRoute.chooseProvider', 'Choose an API provider')}
            </p>
          )}
        </div>
      </div>
      <NativeChatModelRouteStatus
        onRefresh={surface === 'models' ? undefined : refreshModels}
        sourceError={props.sourceError}
        error={error}
      />
    </div>
  )
}

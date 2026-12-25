import type { Translate } from '@/i18n/use-translate'
import {
  useCcSwitchModelCatalog,
  useOfficialModelCatalog
} from '@/hooks/use-cc-switch-model-catalog'
import type {
  CcSwitchApp,
  CcSwitchModel,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatModelPillLabel,
  nativeChatSessionChoiceLabel
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import {
  effortCandidateValue,
  matchEffortChoice,
  orderEffortLevels
} from '../../../../../../../shared/agent-session/options/view/effort-level-order'
import {
  formatHumanReadableModelId,
  sameDshModelId
} from '../../../../../../../shared/agent-session/options/dsh-model-id'
import { nativeChatFastModeState } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-speed-tiers'
import { resolveOfficialModelReasoningLevels } from '../../../../../../../shared/cc-switch/official-model-reasoning-levels'
import { nativeChatModelSettings } from './native-chat-model-settings'
import {
  agentModelBrand,
  clientModelBrand,
  modelBrandPublisher,
  nativeChatModelBrand
} from './native-chat-model-brand'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
import { isProviderAccountAuth, isProviderApiAuth } from './provider-auth-mode'
import { currentEffortDisplayValue } from './native-chat-effort-descriptors'

const DEFAULT_TRIGGER_METER_CHOICES = [
  { value: 'low' },
  { value: 'medium' },
  { value: 'high' },
  { value: 'xhigh' },
  { value: 'max' }
] as const

export function useNativeChatModelEffort(args: {
  app: CcSwitchApp | undefined
  agent?: string
  providerId: string | undefined
  route: CcSwitchRoute | null | undefined
  provider: CcSwitchProvider | undefined
  selectedProviderLabel: string | undefined
  model: SessionOptionDescriptor
  options: readonly SessionOptionDescriptor[]
  selection: NativeChatCcSwitchControl['selection']
  currentModel: string | undefined
  apiProviderRoute: boolean
  editingCurrentSource: boolean
  t: Translate
}) {
  const {
    app,
    agent,
    providerId,
    route,
    provider,
    selectedProviderLabel,
    model,
    options,
    selection,
    currentModel,
    apiProviderRoute,
    editingCurrentSource,
    t
  } = args
  const prewarmCurrent = !route && provider?.current && isProviderApiAuth(provider)
  const catalog = useCcSwitchModelCatalog(
    app,
    providerId || prewarmCurrent ? provider : undefined,
    true
  )
  const currentBrand = nativeChatModelBrand(currentModel)
  const selectedCatalog = useOfficialModelCatalog(
    app,
    currentBrand === 'other' && app ? clientModelBrand(app) : currentBrand
  )
  const ccModel = selectedCatalog.models.find((entry) => sameDshModelId(entry.id, currentModel))
  const apiCatalogModel = catalog.models.find((entry) => sameDshModelId(entry.id, currentModel))
  const providerModel = provider?.models.find((entry) => sameDshModelId(entry.id, currentModel))
  const listedChoice =
    model.kind.type === 'select'
      ? model.kind.choices.find((entry) => sameDshModelId(entry.value, currentModel))
      : undefined
  const configuredCatalogModel = providerModel?.reasoningConfigured ? providerModel : undefined
  const declaredApiModel =
    apiCatalogModel &&
    (apiCatalogModel.reasoningLevels.length > 0 || apiCatalogModel.reasoningUnavailable)
      ? apiCatalogModel
      : undefined
  const effortModel = apiProviderRoute
    ? (declaredApiModel ?? configuredCatalogModel ?? apiCatalogModel)
    : route
      ? isProviderAccountAuth(provider)
        ? (providerModel ?? ccModel)
        : undefined
      : ccModel
  const settings = nativeChatModelSettings(
    model,
    options,
    selection,
    effortModel,
    !route || isProviderAccountAuth(provider),
    t,
    Boolean(apiProviderRoute && catalog.error)
  )
  const message = effortCatalogMessage({
    apiProviderRoute,
    editingCurrentSource,
    loading: catalog.loading && !provider?.models.length,
    error: catalog.error,
    currentModel,
    apiCatalogModel,
    configuredCatalogModel,
    t
  })
  const effectiveRoute = selection?.effectiveRoute
  const rawLabel =
    (effectiveRoute?.source === 'native_api' && !route ? effectiveRoute.modelId : undefined) ??
    providerModel?.label ??
    listedChoice?.label ??
    ccModel?.label ??
    apiCatalogModel?.label ??
    route?.model ??
    effectiveRoute?.modelId ??
    nativeChatModelPillLabel(model, say)
  const label = formatHumanReadableModelId(rawLabel, {
    stripProviderPrefix: app === 'dsh' || agent === 'dsh',
    sourceName: selectedProviderLabel
  })
  const detectedBrand = nativeChatModelBrand(currentModel, label)
  const resolvedBrand = detectedBrand !== 'other' ? detectedBrand : agentModelBrand(agent)
  const brand = modelBrandPublisher(resolvedBrand, t)
  const providerLabel =
    selectedProviderLabel ??
    (route
      ? brand
      : app
        ? t('modelRoute.nativeSource', 'Client configuration')
        : brand || t('modelRoute.nativeSource', 'Client configuration'))
  const { effort, effortLabel, speed } = settings
  const effortValue = currentEffortDisplayValue(
    effort,
    effectiveRoute?.effort,
    selection?.defaultEffort
  )
  const orderedEffortChoices =
    effort?.kind.type === 'select'
      ? orderEffortLevels(
          effort.kind.choices.filter((choice) => choice.value !== 'default' && !choice.unlisted)
        )
      : []
  const explicitEffortValue =
    effort?.kind.type === 'select' ? effortCandidateValue(effort.kind.currentValue) : undefined
  const activeMeterValue = orderedEffortChoices.length >= 2 ? explicitEffortValue : undefined
  const meter =
    orderedEffortChoices.length >= 2
      ? {
          choices: orderedEffortChoices,
          currentValue: activeMeterValue
        }
      : {
          choices: DEFAULT_TRIGGER_METER_CHOICES,
          currentValue: undefined
        }
  const activeEffortChoice = activeMeterValue
    ? orderedEffortChoices.find((choice) => choice.value === activeMeterValue)
    : undefined
  const resolvedEffortLabel =
    (effectiveRoute?.source === 'native_api' && !route ? effectiveRoute.effort : undefined) ??
    effortLabel ??
    (activeEffortChoice
      ? nativeChatSessionChoiceLabel(activeEffortChoice, say, 'effort')
      : orderedEffortChoices.length >= 2
        ? t('modelRoute.defaultEffort', 'Default')
        : 'Standard')
  const trigger = {
    picked: Boolean(
      currentModel &&
      (route
        ? selection?.modelPicked
        : model.modelPicked &&
          (!model.fallbackModel || model.fallbackModel === model.kind.currentValue))
    ),
    detail: [providerLabel, resolvedEffortLabel].filter(Boolean).join(' · '),
    sourceLabel: providerLabel,
    effortLabel: resolvedEffortLabel,
    meter,
    fast: nativeChatFastModeState(speed)
  }
  const summary = [
    label,
    trigger.detail || resolvedEffortLabel,
    trigger.fast ? say('fast') : undefined
  ]
    .filter(Boolean)
    .join(' ')
  return { ...settings, label, trigger, summary, catalog, message, effortValue }
}

function effortCatalogMessage(args: {
  apiProviderRoute: boolean
  editingCurrentSource: boolean
  loading: boolean
  error: string | null
  currentModel: string | undefined
  apiCatalogModel: CcSwitchModel | undefined
  configuredCatalogModel: CcSwitchModel | undefined
  t: Translate
}): string | null {
  const {
    apiProviderRoute,
    editingCurrentSource,
    loading,
    error,
    currentModel,
    apiCatalogModel,
    configuredCatalogModel,
    t
  } = args
  if (!apiProviderRoute || !editingCurrentSource) {
    return null
  }
  if (loading) {
    return t('modelRoute.loadingProviderModels', 'Fetching provider models…')
  }
  if (error) {
    // Keep the slider usable with fallback levels when the provider's /models endpoint is unreachable.
    return null
  }
  const officialSpec = resolveOfficialModelReasoningLevels(currentModel)
  if (
    apiCatalogModel?.reasoningUnavailable ||
    configuredCatalogModel?.reasoningUnavailable ||
    officialSpec?.unavailable
  ) {
    return t('modelRoute.noEffort', 'This provider has no adjustable reasoning level')
  }
  if (officialSpec && officialSpec.levels.length > 0) {
    return null
  }
  if (
    apiCatalogModel &&
    !apiCatalogModel.reasoningLevels.length &&
    !configuredCatalogModel?.reasoningConfigured
  ) {
    return t(
      'modelRoute.effortLevelsNotDeclared',
      'This model’s catalog does not declare adjustable reasoning levels.'
    )
  }
  if (!apiCatalogModel && !configuredCatalogModel?.reasoningConfigured) {
    return t(
      'modelRoute.effortModelNotListed',
      'This model is not in the selected provider’s catalog.'
    )
  }
  return null
}

/** Synthesize an interactive effort descriptor while browsing models on another provider/runtime. */
export function buildBrowsedEffortDescriptor(args: {
  editingCurrentSource: boolean
  effort: SessionOptionDescriptor | undefined
  pendingEffort: string
  browsedEfforts?: readonly string[]
  label: string
}): SessionOptionDescriptor | undefined {
  if (args.editingCurrentSource) {
    return args.effort
  }
  const browsed = (args.browsedEfforts ?? [])
    .map((value) => value.trim())
    .filter((value, index, list) => value.length > 0 && list.indexOf(value) === index)
  const levels = orderEffortLevels(
    (browsed.length >= 2 ? browsed : ['low', 'medium', 'high']).map((value) => ({ value }))
  ).map((choice) => choice.value)
  const choices = levels.map((value) => ({ value, label: value }))
  const currentValue =
    matchEffortChoice(choices, args.pendingEffort)?.value ?? levels[1] ?? levels[0]
  return {
    id: 'effort',
    category: 'thought_level',
    label: args.label,
    transport: 'agent-session',
    settable: true,
    valueSource: 'applied',
    kind: {
      type: 'select',
      ...(currentValue ? { currentValue } : {}),
      choices
    }
  }
}

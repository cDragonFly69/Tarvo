import type { Translate } from '@/i18n/use-translate'
import {
  isCcSwitchEffort,
  type CcSwitchModel
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  effortCandidateValue,
  effortLevelRank,
  orderEffortLevels,
  resolveEffortChoice
} from '../../../../../../../shared/agent-session/options/view/effort-level-order'
import { resolveOfficialModelReasoningLevels } from '../../../../../../../shared/cc-switch/official-model-reasoning-levels'
import type {
  SessionOptionDescriptor,
  SessionOptionSelectChoice
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatSessionChoiceLabel,
  selectedNativeChatChoice
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
import { isNativeChatSpeedOption } from './NativeChatSessionSpeedButton'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import {
  choicesWithEffort,
  isEffortOption,
  normalizeEffortOption
} from './native-chat-effort-descriptors'

export { isEffortOption }

const FALLBACK_API_REASONING_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export const UNDECLARED_OFFICIAL_TIER = 'Official vendor tier; this provider does not declare it'

export function nativeChatModelSettings(
  model: SessionOptionDescriptor,
  options: readonly SessionOptionDescriptor[],
  selection: NativeChatCcSwitchControl['selection'],
  ccModel: CcSwitchModel | undefined,
  allowNativeEffortFallback: boolean,
  t: Translate,
  catalogUnavailableFallback = false
) {
  const route = selection?.route
  const modelOptions = options.filter((option) => option.category !== 'model')
  const nativeEffort = modelOptions.find(isEffortOption)
  const levels = route
    ? orderEffortLevels(
        routedReasoningChoices(
          route.model,
          ccModel,
          model,
          nativeEffort,
          allowNativeEffortFallback,
          catalogUnavailableFallback
        ).filter((choice) => choice.value !== 'default')
      )
    : []
  const nativeEffortValue =
    nativeEffort?.kind.type === 'select' && nativeEffort.kind.currentValue !== 'default'
      ? effortCandidateValue(nativeEffort.kind.currentValue)
      : undefined
  const nativeEffortExplicit =
    nativeEffortValue !== undefined &&
    nativeEffort?.valueSource !== 'unknown' &&
    nativeEffort?.valueSource !== 'default'
  const configuredEffortValue =
    !nativeEffortExplicit && selection?.defaultEffort && selection.defaultEffort !== 'default'
      ? effortCandidateValue(selection.defaultEffort)
      : undefined
  const resolvedNativeEffort = configuredEffortValue ?? nativeEffortValue
  const nativeModelId =
    model.fallbackModel ?? (model.kind.type === 'select' ? model.kind.currentValue : undefined)
  const nativeEffortChoiceCount =
    nativeEffort?.kind.type === 'select'
      ? nativeEffort.kind.choices.filter((choice) => choice.value !== 'default' && !choice.unlisted)
          .length
      : 0
  const nativeOfficialSpec =
    !route && nativeEffortChoiceCount < 2
      ? resolveOfficialModelReasoningLevels(nativeModelId)
      : null
  const nativeOfficialLevels =
    nativeOfficialSpec && !nativeOfficialSpec.unavailable && nativeOfficialSpec.levels.length >= 2
      ? orderEffortLevels(nativeOfficialSpec.levels.map((value) => ({ value, label: value })))
      : null
  const withoutEffort = modelOptions.filter((option) => !isEffortOption(option))
  const replaceEffort = (effort: SessionOptionDescriptor) =>
    modelOptions.map((option) => (option === nativeEffort ? effort : option))
  let shownOptions: readonly SessionOptionDescriptor[]
  if (route) {
    const requestedRoute = effortCandidateValue(route.effort)
    const resolution = resolveEffortChoice(levels, {
      requested: requestedRoute ?? resolvedNativeEffort,
      defaults: [selection?.defaultEffort]
    })
    const preserveConfiguredDefault =
      levels.length > 0 &&
      !requestedRoute &&
      !nativeEffortExplicit &&
      configuredEffortValue !== undefined &&
      resolution?.choice.value !== configuredEffortValue
    const currentEffort = preserveConfiguredDefault
      ? configuredEffortValue
      : resolution?.choice.value
    const effortChoices = preserveConfiguredDefault
      ? choicesWithEffort(levels, configuredEffortValue)
      : levels
    shownOptions = [
      ...withoutEffort,
      {
        id: 'effort',
        label: t('modelRoute.reasoning', 'Reasoning level'),
        category: 'thought_level',
        transport: 'agent-session',
        valueSource:
          requestedRoute && resolution?.source === 'requested'
            ? 'applied'
            : currentEffort
              ? 'default'
              : 'unknown',
        settable:
          (selection?.canChange === true || selection?.canChangeOptions === true) &&
          levels.length > 0,
        kind: {
          type: 'select',
          ...(currentEffort ? { currentValue: currentEffort } : {}),
          choices: effortChoices
        }
      }
    ]
  } else if (nativeOfficialLevels) {
    const resolution = resolveEffortChoice(nativeOfficialLevels, {
      requested: resolvedNativeEffort,
      defaults: [selection?.defaultEffort]
    })
    const preserveConfiguredDefault =
      !nativeEffortExplicit &&
      configuredEffortValue !== undefined &&
      resolution?.choice.value !== configuredEffortValue
    const currentEffort = preserveConfiguredDefault
      ? configuredEffortValue
      : resolution?.choice.value
    const effortChoices = preserveConfiguredDefault
      ? choicesWithEffort(nativeOfficialLevels, configuredEffortValue)
      : nativeOfficialLevels
    shownOptions = [
      ...withoutEffort,
      {
        id: nativeEffort?.id ?? 'effort',
        label: nativeEffort?.label ?? t('modelRoute.reasoning', 'Reasoning level'),
        category: 'thought_level',
        transport: nativeEffort?.transport ?? 'agent-session',
        valueSource:
          nativeEffortExplicit && resolution?.source === 'requested'
            ? (nativeEffort?.valueSource ?? 'applied')
            : currentEffort
              ? 'default'
              : 'unknown',
        settable: Boolean(nativeEffort?.settable ?? model.settable),
        kind: {
          type: 'select',
          ...(currentEffort ? { currentValue: currentEffort } : {}),
          choices: effortChoices
        }
      }
    ]
  } else if (configuredEffortValue && nativeEffort?.kind.type === 'select') {
    const effort = normalizeEffortOption(
      {
        ...nativeEffort,
        valueSource: 'default',
        kind: {
          ...nativeEffort.kind,
          currentValue: configuredEffortValue,
          choices: choicesWithEffort(nativeEffort.kind.choices, configuredEffortValue)
        }
      },
      [configuredEffortValue, selection?.defaultEffort]
    )
    shownOptions = replaceEffort(effort)
  } else {
    shownOptions = nativeEffort
      ? replaceEffort(normalizeEffortOption(nativeEffort, [selection?.defaultEffort]))
      : modelOptions
  }
  const effort = shownOptions.find(isEffortOption)
  const speed = shownOptions.find(isNativeChatSpeedOption)
  const effortChoice = effort ? selectedNativeChatChoice(effort) : null
  const effortLabel = effortChoice
    ? nativeChatSessionChoiceLabel(effortChoice, say, 'effort')
    : undefined
  return { shownOptions, effort, speed, effortLabel }
}

export function routedReasoningChoices(
  modelId: string,
  sourceModel: CcSwitchModel | undefined,
  nativeModel: Pick<SessionOptionDescriptor, 'kind' | 'transport'>,
  nativeEffort: SessionOptionDescriptor | undefined,
  allowNativeEffortFallback = true,
  catalogUnavailableFallback = false
): SessionOptionSelectChoice[] {
  if (allowNativeEffortFallback && nativeModel.kind.type === 'select') {
    const listed = nativeModel.kind.choices.find(
      (entry) => entry.value === modelId && !entry.unlisted
    )?.listedEfforts
    if (listed) {
      return listed.filter(isCcSwitchEffort).map((value) => ({ value, label: value }))
    }
  }
  if (
    sourceModel &&
    (sourceModel.reasoningLevels.length ||
      sourceModel.reasoningUnavailable ||
      sourceModel.reasoningConfigured)
  ) {
    if (sourceModel.reasoningUnavailable || sourceModel.reasoningLevels.length === 0) {
      return []
    }
    const declared = sourceModel.reasoningLevels
    const officialSpec = resolveOfficialModelReasoningLevels(modelId)
    if (!officialSpec || officialSpec.unavailable) {
      return declared.map((value) => ({ value, label: value }))
    }
    const declaredRanks = declared.flatMap((level) => effortLevelRank(level) ?? [])
    const hasLowerStandardTier = declaredRanks.some((rank) => rank <= 4)
    const topDeclared = Math.max(-1, ...declaredRanks)
    // A relay listing only lower tiers usually just omits the vendor's upper ones; offer them, marked.
    const officialExtras = officialSpec.levels.filter((level) =>
      hasLowerStandardTier ? (effortLevelRank(level) ?? -1) > topDeclared : true
    )
    return orderEffortLevels([
      ...declared.map((value) => ({ value, label: value })),
      ...officialExtras
        .filter((level) => !declared.includes(level))
        .map((value) => ({
          value,
          label: value,
          ...(hasLowerStandardTier ? { description: UNDECLARED_OFFICIAL_TIER } : {})
        }))
    ])
  }
  const officialSpec = resolveOfficialModelReasoningLevels(modelId)
  if (officialSpec) {
    return officialSpec.unavailable
      ? []
      : officialSpec.levels.map((value) => ({ value, label: value }))
  }
  const nativeChoices =
    nativeEffort?.kind.type === 'select'
      ? nativeEffort.kind.choices.filter(
          (choice) => !choice.unlisted && isCcSwitchEffort(choice.value)
        )
      : []
  if (catalogUnavailableFallback || !allowNativeEffortFallback) {
    return nativeChoices.length >= 2
      ? nativeChoices
      : FALLBACK_API_REASONING_LEVELS.map((value) => ({ value, label: value }))
  }
  if (
    nativeModel.transport !== 'agent-session' ||
    nativeModel.kind.type !== 'select' ||
    nativeModel.kind.currentValue !== modelId ||
    !nativeModel.kind.choices.some((choice) => choice.value === modelId && !choice.unlisted) ||
    nativeChoices.length < 2
  ) {
    return []
  }
  return nativeChoices
}

import type { Translate } from '@/i18n/use-translate'
import {
  isCcSwitchEffort,
  type CcSwitchModel
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  effortLevelRank,
  orderEffortLevels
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

const FALLBACK_API_REASONING_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export const UNDECLARED_OFFICIAL_TIER = 'Official vendor tier; this provider does not declare it'

export function isEffortOption(option: SessionOptionDescriptor): boolean {
  return option.id === 'effort' || option.category === 'thought_level'
}

function choicesWithEffort(
  choices: readonly SessionOptionSelectChoice[],
  effort: string | undefined
): SessionOptionSelectChoice[] {
  if (!effort || choices.some((choice) => choice.value === effort)) {
    return [...choices]
  }
  return orderEffortLevels([...choices, { value: effort, label: effort, unlisted: true }])
}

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
      ? nativeEffort.kind.currentValue
      : undefined
  const nativeEffortExplicit =
    nativeEffortValue !== undefined &&
    nativeEffort?.valueSource !== 'unknown' &&
    nativeEffort?.valueSource !== 'default'
  const configuredEffortValue =
    !nativeEffortExplicit && selection?.defaultEffort && selection.defaultEffort !== 'default'
      ? selection.defaultEffort
      : undefined
  const resolvedNativeEffort = configuredEffortValue ?? nativeEffortValue
  const currentEffort = route ? (route.effort ?? resolvedNativeEffort) : undefined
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
  const shownOptions: readonly SessionOptionDescriptor[] = route
    ? [
        ...modelOptions.filter((option) => !isEffortOption(option)),
        {
          id: 'effort',
          label: t('modelRoute.reasoning', 'Reasoning level'),
          category: 'thought_level',
          transport: 'agent-session',
          valueSource: route.effort ? 'applied' : currentEffort ? 'default' : 'unknown',
          settable:
            (selection?.canChange === true || selection?.canChangeOptions === true) &&
            levels.length > 0,
          kind: {
            type: 'select',
            ...(currentEffort ? { currentValue: currentEffort } : {}),
            choices: choicesWithEffort(levels, currentEffort)
          }
        }
      ]
    : nativeOfficialLevels
      ? [
          ...modelOptions.filter((option) => !isEffortOption(option)),
          {
            id: nativeEffort?.id ?? 'effort',
            label: nativeEffort?.label ?? t('modelRoute.reasoning', 'Reasoning level'),
            category: 'thought_level',
            transport: nativeEffort?.transport ?? 'agent-session',
            valueSource: nativeEffortExplicit
              ? (nativeEffort?.valueSource ?? 'applied')
              : resolvedNativeEffort
                ? 'default'
                : 'unknown',
            settable: Boolean(nativeEffort?.settable ?? model.settable),
            kind: {
              type: 'select',
              ...(resolvedNativeEffort ? { currentValue: resolvedNativeEffort } : {}),
              choices: choicesWithEffort(nativeOfficialLevels, resolvedNativeEffort)
            }
          }
        ]
      : configuredEffortValue && nativeEffort?.kind.type === 'select'
        ? modelOptions.map((option) =>
            option === nativeEffort && option.kind.type === 'select'
              ? {
                  ...option,
                  valueSource: 'default',
                  kind: {
                    ...option.kind,
                    currentValue: configuredEffortValue,
                    choices: choicesWithEffort(option.kind.choices, configuredEffortValue)
                  }
                }
              : option
          )
        : modelOptions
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

import {
  effortCandidateValue,
  orderEffortLevels,
  resolveEffortChoice
} from '../../../../../../../shared/agent-session/options/view/effort-level-order'
import type {
  SessionOptionDescriptor,
  SessionOptionSelectChoice
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'

export function isEffortOption(option: SessionOptionDescriptor): boolean {
  return option.id === 'effort' || option.category === 'thought_level'
}

export function choicesWithEffort(
  choices: readonly SessionOptionSelectChoice[],
  effort: string | undefined
): SessionOptionSelectChoice[] {
  if (!effort || choices.some((choice) => choice.value === effort)) {
    return [...choices]
  }
  return orderEffortLevels([...choices, { value: effort, label: effort, unlisted: true }])
}

export function currentEffortDisplayValue(
  effort: SessionOptionDescriptor | undefined,
  effectiveEffort: string | undefined,
  defaultEffort: string | undefined
): string | undefined {
  return (
    effortCandidateValue(effort?.kind.type === 'select' ? effort.kind.currentValue : undefined) ??
    effortCandidateValue(effectiveEffort) ??
    effortCandidateValue(defaultEffort)
  )
}

export function normalizeEffortOption(
  option: SessionOptionDescriptor,
  defaults: readonly (string | undefined)[] = []
): SessionOptionDescriptor {
  if (!isEffortOption(option) || option.kind.type !== 'select') {
    return option
  }
  const choices = option.kind.choices.filter((choice) => choice.value.trim().length > 0)
  const selectable = choices.filter((choice) => choice.value !== 'default')
  const pool = selectable.length > 0 ? selectable : choices
  const resolution = resolveEffortChoice(pool, {
    requested: option.kind.currentValue,
    defaults
  })
  if (!resolution) {
    return option
  }
  const sameChoices = pool.length === option.kind.choices.length
  const exact =
    resolution.source === 'requested' && resolution.choice.value === option.kind.currentValue
  if (exact && sameChoices) {
    return option
  }
  return {
    ...option,
    valueSource: exact ? option.valueSource : 'default',
    kind: {
      ...option.kind,
      currentValue: resolution.choice.value,
      choices: sameChoices ? option.kind.choices : pool
    }
  }
}

import type { SessionOptionSelectChoice } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'

const NO_DSH_CHOICES: readonly SessionOptionSelectChoice[] = []

export function dshCcSwitchModelChoices(
  providers: readonly CcSwitchProvider[] | undefined
): readonly SessionOptionSelectChoice[] {
  if (!providers || providers.length === 0) {
    return NO_DSH_CHOICES
  }
  const choices: SessionOptionSelectChoice[] = []
  for (const provider of providers) {
    if (provider.unavailableReason) {
      continue
    }
    for (const model of provider.models) {
      choices.push({
        value: model.id,
        label: `${model.label} · ${provider.name}`,
        description: provider.name,
        ...(model.reasoningLevels.length > 0 ? { listedEfforts: model.reasoningLevels } : {})
      })
    }
  }
  return choices
}

export function mergeBrandScopedModelChoices(
  primary: readonly SessionOptionSelectChoice[],
  extra: readonly SessionOptionSelectChoice[]
): readonly SessionOptionSelectChoice[] {
  if (extra.length === 0) {
    return primary
  }
  if (primary.length === 0) {
    return extra
  }
  const seen = new Set(primary.map((choice) => choice.value))
  return [...primary, ...extra.filter((choice) => !seen.has(choice.value))]
}

export function dshModelPick(
  model: string,
  providers: readonly CcSwitchProvider[] | undefined,
  fallback: CcSwitchProvider | undefined,
  app: string | undefined,
  startChat: boolean
): { provider: CcSwitchProvider | undefined; startChat: boolean } {
  const owner = providers?.find(
    (provider) => !provider.unavailableReason && provider.models.some((entry) => entry.id === model)
  )
  if (!owner) {
    return { provider: fallback, startChat }
  }
  return { provider: owner, startChat: startChat || app !== 'dsh' }
}

export function dshPickBlocked(
  picked: { startChat: boolean },
  canSelect: boolean,
  unavailableReason: string | undefined,
  hasStartChat: boolean
): boolean {
  return (
    (!picked.startChat && (!canSelect || Boolean(unavailableReason))) ||
    (picked.startChat && !hasStartChat)
  )
}

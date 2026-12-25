import type { SessionOptionSelectChoice } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  parseDshTupleModelId,
  sameDshModelId
} from '../../../../../../../shared/agent-session/options/dsh-model-id'

export type DshBrandScopedChoice = SessionOptionSelectChoice & { brand: 'deepseek' }

const NO_DSH_CHOICES: readonly DshBrandScopedChoice[] = []

/** A chosen DeepSeek provider lists only its own models. Brand browse still passes every provider. */
export function dshProvidersForModelList(
  providers: readonly CcSwitchProvider[] | undefined,
  app: string | undefined,
  providerId: string | undefined
): readonly CcSwitchProvider[] | undefined {
  if (!providers || app !== 'dsh' || !providerId) {
    return providers
  }
  const matched = providers.filter((provider) => provider.id === providerId)
  return matched.length > 0 ? matched : providers
}

export function dshCcSwitchModelChoices(
  providers: readonly CcSwitchProvider[] | undefined
): readonly DshBrandScopedChoice[] {
  if (!providers || providers.length === 0) {
    return NO_DSH_CHOICES
  }
  const choices: DshBrandScopedChoice[] = []
  for (const provider of providers) {
    if (provider.unavailableReason) {
      continue
    }
    for (const model of provider.models) {
      choices.push({
        value: model.id,
        label: `${model.label} · ${provider.name}`,
        description: provider.name,
        brand: 'deepseek',
        ...(model.reasoningLevels.length > 0 ? { listedEfforts: model.reasoningLevels } : {})
      })
    }
  }
  return choices
}

export function mergeBrandScopedModelChoices<T extends SessionOptionSelectChoice>(
  primary: readonly T[],
  extra: readonly T[]
): readonly T[] {
  if (extra.length === 0) {
    return primary
  }
  if (primary.length === 0) {
    return extra
  }
  return [
    ...primary,
    ...extra.filter((choice) => !primary.some((entry) => sameDshModelId(entry.value, choice.value)))
  ]
}

export function dshModelPick(
  model: string,
  providers: readonly CcSwitchProvider[] | undefined,
  fallback: CcSwitchProvider | undefined,
  app: string | undefined,
  startChat: boolean
): { provider: CcSwitchProvider | undefined; model: string; startChat: boolean } {
  for (const candidate of providers ?? []) {
    if (candidate.unavailableReason) {
      continue
    }
    const matched = candidate.models.find((entry) => sameDshModelId(entry.id, model))
    if (matched) {
      return { provider: candidate, model: matched.id, startChat: startChat || app !== 'dsh' }
    }
  }
  // A native DSH tuple (e.g. `["deepseek-official","deepseek-flash"]`) not owned by any CC Switch
  // provider belongs to the native DSH client rather than the previously bound CC Switch provider.
  if (app === 'dsh' && parseDshTupleModelId(model)) {
    return { provider: undefined, model, startChat }
  }
  return { provider: fallback, model, startChat }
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

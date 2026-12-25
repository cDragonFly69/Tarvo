import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import { sameDshModelId } from '../../../../../../../shared/agent-session/options/dsh-model-id'
import { dshModelPick, dshPickBlocked } from './dsh-cc-switch-model-choices'

export function chooseModelRouteSource(input: {
  next?: CcSwitchProvider
  busy: boolean
  currentClient: boolean
  canChangeRoute: boolean
  currentValue: string | undefined
  fallbackModel?: string
  setChosenProviderId: (id: string | null | undefined) => void
  setError: (error: string | null) => void
  setSaving: (saving: boolean) => void
  onSelect: (model: string, provider?: CcSwitchProvider, sourceOnly?: boolean) => Promise<void>
}): void {
  const { next } = input
  if (input.busy) {
    return
  }
  input.setChosenProviderId(next?.id ?? null)
  input.setError(null)
  if (!input.currentClient || !input.canChangeRoute || next?.unavailableReason) {
    return
  }
  const models = next?.models.length ? next.models : next?.catalogSnapshot?.models
  const model =
    models?.length && !models.some((entry) => entry.id === input.currentValue)
      ? (models.find((entry) => entry.configured) ?? models[0])?.id
      : (input.currentValue ?? input.fallbackModel)
  if (!model) {
    return
  }
  input.setSaving(true)
  void input
    .onSelect(model, next, true)
    .catch((cause: unknown) => {
      input.setChosenProviderId(undefined)
      input.setError(cause instanceof Error ? cause.message : String(cause))
    })
    .finally(() => input.setSaving(false))
}

export function chooseListedModel(input: {
  model: string
  dshProviders: readonly CcSwitchProvider[] | undefined
  provider: CcSwitchProvider | undefined
  app: string | undefined
  requiresNewChat: boolean
  currentClient: boolean
  providerId: string | undefined
  currentProvider?: string
  currentValue: string | undefined
  selected: boolean
  busy: boolean
  canSelect: boolean
  unavailableReason?: string
  onStartChat?: (model: string, provider?: CcSwitchProvider) => Promise<void>
  onSelect: (model: string, provider?: CcSwitchProvider, sourceOnly?: boolean) => Promise<void>
  setError: (error: string | null) => void
  setSaving: (saving: boolean) => void
}): void {
  const current =
    input.currentClient &&
    input.providerId === input.currentProvider &&
    sameDshModelId(input.model, input.currentValue)
  const picked = dshModelPick(
    input.model,
    input.dshProviders,
    input.provider,
    input.app,
    input.requiresNewChat
  )
  if (
    !input.selected ||
    input.busy ||
    (!current &&
      dshPickBlocked(picked, input.canSelect, input.unavailableReason, Boolean(input.onStartChat)))
  ) {
    return
  }
  input.setError(null)
  input.setSaving(true)
  void Promise.resolve()
    .then(() =>
      picked.startChat
        ? input.onStartChat!(picked.model, picked.provider)
        : input.onSelect(picked.model, picked.provider)
    )
    .catch((cause: unknown) => {
      input.setError(cause instanceof Error ? cause.message : String(cause))
    })
    .finally(() => input.setSaving(false))
}

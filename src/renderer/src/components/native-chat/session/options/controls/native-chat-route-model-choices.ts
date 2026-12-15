import { getAgentSessionOptionLaunchCatalog } from '../../../../../../../shared/agent-session/options/agent-session-option-catalog'
import { effortLevelRank } from '../../../../../../../shared/agent-session/options/view/effort-level-order'
import { routedReasoningChoices } from './native-chat-model-settings'
import { isProviderApiAuth } from './provider-auth-mode'
import type {
  SessionOptionSelectChoice,
  SessionOptionDescriptor
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  isCcSwitchEffort,
  type CcSwitchApp,
  type CcSwitchModel,
  type CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'

export function nativeChatModelRoute(
  model: string,
  provider: CcSwitchProvider,
  app: CcSwitchApp,
  descriptor: SessionOptionDescriptor,
  options: readonly SessionOptionDescriptor[],
  effort?: unknown,
  officialModel?: CcSwitchModel
) {
  const configuredModel = provider.models.find((entry) => entry.id === model)
  const sourceModel =
    isProviderApiAuth(provider) && !configuredModel?.reasoningConfigured
      ? undefined
      : (officialModel ?? configuredModel)
  const allowedEfforts = isCcSwitchEffort(effort)
    ? routedReasoningChoices(
        model,
        sourceModel,
        descriptor,
        options.find((option) => option.id === 'effort'),
        !isProviderApiAuth(provider)
      )
    : []
  let resolvedEffort: string | undefined
  if (isCcSwitchEffort(effort) && allowedEfforts.length > 0) {
    if (allowedEfforts.some((choice) => choice.value === effort)) {
      resolvedEffort = effort
    } else {
      const requestedRank = effortLevelRank(effort)
      if (requestedRank !== undefined) {
        const rankedAllowed = allowedEfforts
          .map((choice) => ({ value: choice.value, rank: effortLevelRank(choice.value) }))
          .filter((entry): entry is { value: string; rank: number } => entry.rank !== undefined)
          .sort((a, b) => a.rank - b.rank)
        const steppedDown = rankedAllowed.toReversed().find((entry) => entry.rank <= requestedRank)
        resolvedEffort = steppedDown?.value ?? rankedAllowed[0]?.value
      }
    }
  }
  return {
    app,
    providerId: provider.id,
    model,
    ...(resolvedEffort ? { effort: resolvedEffort } : {})
  }
}

export function nativeChatRouteModelChoices(
  current: readonly SessionOptionSelectChoice[],
  client?: CcSwitchApp
) {
  const choices = new Map(
    current.filter((choice) => !client || !choice.unlisted).map((choice) => [choice.value, choice])
  )
  for (const app of client ? [client] : (['codex', 'claude'] as const)) {
    for (const model of getAgentSessionOptionLaunchCatalog(app)?.models ?? []) {
      if (!choices.has(model.id)) {
        choices.set(model.id, {
          value: model.id,
          label: model.label,
          description: model.description
        })
      }
    }
  }
  return [...choices.values()]
}

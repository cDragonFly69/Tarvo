import { getAgentSessionOptionLaunchCatalog } from '../../../../../../../shared/agent-session/options/agent-session-option-catalog'
import {
  effortCandidateValue,
  resolveEffortChoice
} from '../../../../../../../shared/agent-session/options/view/effort-level-order'
import { routedReasoningChoices } from './native-chat-model-settings'
import { isEffortOption } from './native-chat-effort-descriptors'
import { isProviderAccountAuth, isProviderApiAuth } from './provider-auth-mode'
import type {
  SessionOptionSelectChoice,
  SessionOptionDescriptor
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type {
  CcSwitchApp,
  CcSwitchModel,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'

export function nativeChatModelRoute(
  model: string,
  provider: CcSwitchProvider,
  app: CcSwitchApp,
  descriptor: SessionOptionDescriptor,
  options: readonly SessionOptionDescriptor[],
  effort?: unknown,
  officialModel?: CcSwitchModel,
  defaultEffort?: string
): CcSwitchRoute {
  const configuredModel = provider.models.find((entry) => entry.id === model)
  const sourceModel =
    isProviderApiAuth(provider) && !configuredModel?.reasoningConfigured
      ? undefined
      : (officialModel ?? configuredModel)
  const allowedEfforts = routedReasoningChoices(
    model,
    sourceModel,
    descriptor,
    options.find(isEffortOption),
    !isProviderApiAuth(provider)
  ).filter((choice) => choice.value !== 'default')
  const resolvedEffort = resolveEffortChoice(allowedEfforts, {
    requested: effortCandidateValue(effort),
    defaults: [effortCandidateValue(defaultEffort)]
  })?.choice.value
  return {
    app,
    providerId: provider.id,
    model,
    ...(resolvedEffort ? { effort: resolvedEffort } : {})
  }
}

export function buildNativeChatModelRoute(input: {
  modelId: string
  provider: CcSwitchProvider
  app: CcSwitchApp
  descriptor: SessionOptionDescriptor
  options: readonly SessionOptionDescriptor[]
  catalogModels: readonly CcSwitchModel[]
  currentEffort?: string
  nextEffort?: string
  defaultEffort?: string
}): CcSwitchRoute {
  const { modelId, provider, app, descriptor, options, catalogModels } = input
  const official = isProviderAccountAuth(provider)
    ? (provider.models.find((entry) => entry.id === modelId) ??
      catalogModels.find((entry) => entry.id === modelId))
    : undefined
  return nativeChatModelRoute(
    modelId,
    provider,
    app,
    descriptor,
    options,
    effortCandidateValue(input.nextEffort) ?? input.currentEffort,
    official,
    input.defaultEffort
  )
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

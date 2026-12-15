// Model and effort choices for the bot worker quota fallback card, reusing the launch and official
// model catalogs the chat composer already shows.
import { getAgentSessionOptionLaunchCatalog } from '../../../../shared/agent-session/options/agent-session-option-catalog'
import type {
  CatalogModel,
  CatalogOption
} from '../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-types'
import { orderEffortLevels } from '../../../../shared/agent-session/options/view/effort-level-order'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import {
  antigravityGatewayAccountId,
  subscriptionAccountId
} from '../../../../shared/cc-switch/cc-switch-subscriptions'
import type { CcSwitchModel, CcSwitchProvider } from '../../../../shared/cc-switch/cc-switch-types'
import { nativeChatSessionChoiceLabel } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from '../native-chat/session/options/controls/native-chat-session-option-labels-text'
import { botAgentLabel } from './bot-presentation'

export type QuotaFallbackOption = { value: string; label: string }

export function quotaFallbackAgentLabel(agent: string): string {
  return isTuiAgent(agent) ? botAgentLabel(agent) : formatAgentTypeLabel(agent)
}

export function quotaFallbackLaunchModels(agent: string | null): readonly CatalogModel[] {
  return agent ? (getAgentSessionOptionLaunchCatalog(agent)?.models ?? []) : []
}

function effortOption(agent: string | null, model: string | undefined): CatalogOption | undefined {
  if (!agent) {
    return undefined
  }
  const catalog = getAgentSessionOptionLaunchCatalog(agent)
  const catalogModel = catalog?.models.find((entry) => entry.id === model)
  return (
    catalogModel?.options.find((option) => option.id === 'effort') ??
    catalog?.unknownModelOptions?.find((option) => option.id === 'effort')
  )
}

/** The chosen provider's own models, else the agent's launch models and official catalog models;
 *  the worker's current model stays selectable when nothing else is known. */
export function quotaFallbackModelOptions(
  agent: string | null,
  provider: CcSwitchProvider | undefined,
  currentModel: string | null,
  officialModels: readonly Pick<CcSwitchModel, 'id' | 'label'>[] = []
): QuotaFallbackOption[] {
  const options: QuotaFallbackOption[] = []
  const seen = new Set<string>()
  const add = (value: string, label: string): void => {
    if (seen.has(value)) {
      return
    }
    seen.add(value)
    options.push({ value, label })
  }
  const own = provider?.models ?? []
  if (own.length > 0) {
    for (const model of own) {
      add(model.id, model.label || model.id)
    }
  } else {
    for (const model of quotaFallbackLaunchModels(agent)) {
      add(model.id, model.label || model.id)
    }
    for (const model of officialModels) {
      add(model.id, model.label || model.id)
    }
  }
  if (options.length === 0 && currentModel) {
    add(currentModel, currentModel)
  }
  return options
}

/** Reasoning levels the provider or launch catalog offers for a model, plus a custom current value. */
export function quotaFallbackEffortOptions(
  agent: string | null,
  provider: CcSwitchProvider | undefined,
  model: string,
  currentEffort: string | null
): QuotaFallbackOption[] {
  const providerLevels = provider?.models.find((entry) => entry.id === model)?.reasoningLevels ?? []
  let options: QuotaFallbackOption[]
  if (providerLevels.length > 0) {
    options = providerLevels.map((level) => ({
      value: level,
      label: nativeChatSessionChoiceLabel({ value: level, label: level }, say, 'effort')
    }))
  } else {
    const effort = effortOption(agent, model)
    options =
      effort?.kind.type === 'select'
        ? effort.kind.choices.map((choice) => ({
            value: choice.value,
            label: nativeChatSessionChoiceLabel(choice, say, 'effort')
          }))
        : []
  }
  if (currentEffort && !options.some((option) => option.value === currentEffort)) {
    options.push({
      value: currentEffort,
      label: nativeChatSessionChoiceLabel(
        { value: currentEffort, label: currentEffort },
        say,
        'effort'
      )
    })
  }
  return orderEffortLevels(options)
}

/** The effort a model starts on: the owner's original pick when it still applies, else the catalog default. */
export function defaultQuotaFallbackEffort(
  agent: string | null,
  model: string,
  original: { agent: string | null; model: string | null; effort: string | null },
  options: readonly QuotaFallbackOption[]
): string {
  const has = (value: string | null): value is string =>
    value !== null && options.some((option) => option.value === value)
  if (agent === original.agent && model === original.model && has(original.effort)) {
    return original.effort
  }
  const effort = effortOption(agent, model)
  if (effort?.kind.type === 'select' && has(effort.kind.defaultValue)) {
    return effort.kind.defaultValue
  }
  return options[0]?.value ?? 'default'
}

/** The subscription or gateway account id a provider id names, for hosts that send it separately. */
export function quotaFallbackAccountId(providerId: string): string | undefined {
  return subscriptionAccountId(providerId) ?? antigravityGatewayAccountId(providerId)
}

/** A provider entry across the CC Switch CLIs, labeled with its CLI in the list. */
export type QuotaFallbackProviderEntry = {
  key: string
  app: 'claude' | 'codex' | 'antigravity'
  provider: CcSwitchProvider
}

export function orderQuotaFallbackProviders(
  providers: readonly CcSwitchProvider[]
): CcSwitchProvider[] {
  return [...providers].sort((a, b) => Number(b.current) - Number(a.current))
}

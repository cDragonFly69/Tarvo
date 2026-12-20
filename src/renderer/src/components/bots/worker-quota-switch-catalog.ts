import { getProviderDisplayName } from '../../../../shared/agent-usage/display/usage-provider-windows'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
// Builds the provider/account/model catalog behind the quota switch card and its quick picks.
import type { Translate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { CcSwitchApp, CcSwitchProvider } from '../../../../shared/cc-switch/cc-switch-types'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { BotWorkerQuotaFallbackBlock } from '../../../../shared/bots/bot-worker-quota-fallback'
import type { WorkerQuotaSwitchCandidate } from '../../../../shared/bots/worker-quota-switch'
import type {
  WorkerQuotaSwitchAccountOption,
  WorkerQuotaSwitchCatalog,
  WorkerQuotaSwitchEngineOption,
  WorkerQuotaSwitchModelOption
} from './worker-quota-switch-catalog-types'
import { workerQuotaCandidateCurrent } from '../../../../shared/bots/worker-quota-switch'
import {
  formatProviderSourceQuotaNumbers,
  resolveProviderSourceRateLimits,
  type ProviderSourceQuotaNumber
} from '../native-chat/session/options/controls/provider-source-account-quota'
import {
  defaultQuotaFallbackEffort,
  quotaFallbackAccountId,
  quotaFallbackAgentLabel,
  quotaFallbackEffortOptions,
  quotaFallbackModelOptions
} from './bot-worker-quota-fallback-options'

export type {
  WorkerQuotaSwitchAccountOption,
  WorkerQuotaSwitchCatalog,
  WorkerQuotaSwitchEngineOption,
  WorkerQuotaSwitchModelOption
} from './worker-quota-switch-catalog-types'

export const WORKER_QUOTA_SWITCH_ENGINES: readonly {
  agent: string
  label: string
  ccApp?: CcSwitchApp
  readingKey?: keyof RateLimitState
}[] = [
  {
    agent: 'claude',
    label: getProviderDisplayName('claude'),
    ccApp: 'claude',
    readingKey: 'claude'
  },
  { agent: 'codex', label: getProviderDisplayName('codex'), ccApp: 'codex', readingKey: 'codex' },
  {
    agent: 'antigravity',
    label: getProviderDisplayName('antigravity'),
    ccApp: 'antigravity',
    readingKey: 'antigravity'
  },
  { agent: 'opencode', label: TUI_AGENT_DISPLAY_NAMES.opencode, readingKey: 'opencodeGo' },
  { agent: 'cursor', label: getProviderDisplayName('cursor'), readingKey: 'cursor' },
  { agent: 'grok', label: getProviderDisplayName('grok'), readingKey: 'grok' },
  { agent: 'minimax', label: getProviderDisplayName('minimax'), readingKey: 'minimax' },
  { agent: 'zcode', label: getProviderDisplayName('zcode'), readingKey: 'zcode' }
]

type OfficialModel = { id: string; label: string }

function modelOptionsFor(input: {
  agent: string
  provider: CcSwitchProvider | undefined
  officialModels: readonly OfficialModel[]
  block: BotWorkerQuotaFallbackBlock | null
}): WorkerQuotaSwitchModelOption[] {
  const { agent, provider, officialModels, block } = input
  const raw = quotaFallbackModelOptions(
    agent,
    provider,
    !provider && block?.agent === agent ? (block.model ?? null) : null,
    officialModels
  )
  const seen = new Set<string>()
  const models: WorkerQuotaSwitchModelOption[] = []
  for (const option of raw) {
    if (seen.has(option.value)) {
      continue
    }
    seen.add(option.value)
    const currentEffort =
      block && block.agent === agent && block.model === option.value ? block.effort : null
    const efforts = quotaFallbackEffortOptions(agent, provider, option.value, currentEffort)
    const defaultEffort = defaultQuotaFallbackEffort(
      agent,
      option.value,
      { agent: block?.agent ?? null, model: block?.model ?? null, effort: block?.effort ?? null },
      efforts
    )
    models.push({ id: option.value, label: option.label, efforts, defaultEffort })
  }
  return models
}

function quotaOf(reading: ProviderRateLimits | null, t: Translate): ProviderSourceQuotaNumber[] {
  return formatProviderSourceQuotaNumbers(reading, t)
}

function remainingOf(quota: readonly ProviderSourceQuotaNumber[]): number | null {
  return quota.length > 0 ? Math.min(...quota.map((item) => item.remainingPercent)) : null
}

function quickCandidateOf(
  account: WorkerQuotaSwitchAccountOption,
  block: BotWorkerQuotaFallbackBlock | null
): WorkerQuotaSwitchCandidate | null {
  if (!block || account.models.length === 0) {
    return null
  }
  const model = account.models.find((entry) => entry.id === block.model) ?? account.models[0]
  if (!model) {
    return null
  }
  const effort = defaultQuotaFallbackEffort(
    account.agent,
    model.id,
    { agent: block.agent, model: block.model, effort: block.effort },
    model.efforts
  )
  return {
    key: account.key,
    agent: account.agent,
    ...(account.providerId ? { providerId: account.providerId } : {}),
    providerName: account.providerName,
    ...(account.accountId ? { accountId: account.accountId } : {}),
    ...(account.accountName ? { accountName: account.accountName } : {}),
    model: model.id,
    ...(effort && effort !== 'default' ? { effort } : {}),
    quota: account.quota.map((item) => ({
      label: item.label,
      remainingPercent: item.remainingPercent
    })),
    remainingPercent: account.remainingPercent,
    exhausted: account.exhausted,
    ...(account.current ? { current: true } : {})
  }
}

function defaultAccount(input: {
  agent: string
  label: string
  provider: undefined
  reading: ProviderRateLimits | null
  officialModels: readonly OfficialModel[]
  block: BotWorkerQuotaFallbackBlock | null
  t: Translate
}): WorkerQuotaSwitchAccountOption {
  const quota = quotaOf(input.reading, input.t)
  const remaining = remainingOf(quota)
  const models = modelOptionsFor({
    agent: input.agent,
    provider: undefined,
    officialModels: input.officialModels,
    block: input.block
  })
  return {
    key: `${input.agent}:default`,
    agent: input.agent,
    providerName: input.label,
    accountName: input.t('bots.quotaSwitch.systemDefault', 'System default'),
    quota,
    remainingPercent: remaining,
    exhausted: remaining !== null && remaining <= 0,
    current: Boolean(input.block && input.block.agent === input.agent),
    models,
    manualModel: models.length === 0
  }
}

function providerAccount(input: {
  app: CcSwitchApp
  provider: CcSwitchProvider
  reading: ProviderRateLimits | null
  officialModels: readonly OfficialModel[]
  block: BotWorkerQuotaFallbackBlock | null
  t: Translate
}): WorkerQuotaSwitchAccountOption {
  const { app, provider, reading, officialModels, block, t } = input
  const quota = quotaOf(reading, t)
  const remaining = remainingOf(quota)
  const accountId = quotaFallbackAccountId(provider.id)
  const accountName = provider.subscription ? provider.name : undefined
  const models = modelOptionsFor({ agent: app, provider, officialModels, block })
  // Only the exhausted account of the same engine is current; another engine's active account
  // must stay available for quick recommendations and the auto policy.
  const sameEngine = Boolean(block && block.agent === app)
  const labelMatches = block
    ? workerQuotaCandidateCurrent(block, { agent: app, providerName: provider.name, accountName })
    : false
  const current =
    sameEngine && (labelMatches || (provider.current === true && !block?.providerLabel?.trim()))
  return {
    key: `${app}:${provider.id}`,
    agent: app,
    providerId: provider.id,
    providerName: provider.name,
    ...(accountId ? { accountId } : {}),
    ...(accountName ? { accountName } : {}),
    quota,
    remainingPercent: remaining,
    exhausted: remaining !== null && remaining <= 0,
    current,
    models,
    manualModel: false
  }
}

export function buildWorkerQuotaSwitchCatalog(input: {
  block: BotWorkerQuotaFallbackBlock | null
  ccProviders: Partial<Record<CcSwitchApp, readonly CcSwitchProvider[]>>
  officialModels: Partial<Record<CcSwitchApp, readonly OfficialModel[]>>
  rateLimits: RateLimitState | null | undefined
  settings: Pick<
    GlobalSettings,
    'activeClaudeManagedAccountId' | 'activeCodexManagedAccountId'
  > | null
  loading: boolean
  error: string
  t: Translate
}): WorkerQuotaSwitchCatalog {
  const { block, ccProviders, officialModels, rateLimits, settings, t } = input
  const engines: WorkerQuotaSwitchEngineOption[] = []
  const candidates: WorkerQuotaSwitchCandidate[] = []
  for (const def of WORKER_QUOTA_SWITCH_ENGINES) {
    const accounts: WorkerQuotaSwitchAccountOption[] = []
    if (def.ccApp) {
      const official = officialModels[def.ccApp] ?? []
      const providers = ccProviders[def.ccApp] ?? []
      if (providers.length > 0) {
        for (const provider of providers) {
          const reading = resolveProviderSourceRateLimits({
            app: def.ccApp,
            provider,
            rateLimits,
            settings
          })
          accounts.push(
            providerAccount({
              app: def.ccApp,
              provider,
              reading,
              officialModels: official,
              block,
              t
            })
          )
        }
      } else {
        const reading = resolveProviderSourceRateLimits({
          app: def.ccApp,
          provider: undefined,
          rateLimits,
          settings
        })
        accounts.push(
          defaultAccount({
            agent: def.agent,
            label: def.label,
            provider: undefined,
            reading,
            officialModels: official,
            block,
            t
          })
        )
      }
    } else {
      const reading =
        def.readingKey && rateLimits
          ? ((rateLimits[def.readingKey] as ProviderRateLimits | null) ?? null)
          : null
      accounts.push(
        defaultAccount({
          agent: def.agent,
          label: def.label,
          provider: undefined,
          reading,
          officialModels: [],
          block,
          t
        })
      )
    }
    const normalizedAccounts = accounts.map((account) => ({
      ...account,
      providerName: account.providerName || quotaFallbackAgentLabel(account.agent)
    }))
    engines.push({ agent: def.agent, label: def.label, accounts: normalizedAccounts })
    for (const account of normalizedAccounts) {
      const candidate = quickCandidateOf(account, block)
      if (candidate) {
        candidates.push(candidate)
      }
    }
  }
  return {
    blockId: block?.id ?? null,
    engines,
    candidates,
    loading: input.loading,
    error: input.error
  }
}

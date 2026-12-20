// Types shared by the quota switch catalog builder and the card that consumes it.
import type { WorkerQuotaSwitchCandidate } from '../../../../shared/bots/worker-quota-switch'
import type { ProviderSourceQuotaNumber } from '../native-chat/session/options/controls/provider-source-account-quota'
import type { QuotaFallbackOption } from './bot-worker-quota-fallback-options'

export type WorkerQuotaSwitchModelOption = {
  id: string
  label: string
  efforts: readonly QuotaFallbackOption[]
  defaultEffort: string
}

export type WorkerQuotaSwitchAccountOption = {
  key: string
  agent: string
  providerId?: string
  providerName: string
  accountId?: string
  accountName?: string
  quota: readonly ProviderSourceQuotaNumber[]
  remainingPercent: number | null
  exhausted: boolean
  current: boolean
  models: readonly WorkerQuotaSwitchModelOption[]
  manualModel: boolean
}

export type WorkerQuotaSwitchEngineOption = {
  agent: string
  label: string
  accounts: readonly WorkerQuotaSwitchAccountOption[]
}

export type WorkerQuotaSwitchCatalog = {
  /** The blocked worker this catalog was built for; null for a standalone catalog. */
  blockId: string | null
  engines: readonly WorkerQuotaSwitchEngineOption[]
  candidates: readonly WorkerQuotaSwitchCandidate[]
  loading: boolean
  error: string
}

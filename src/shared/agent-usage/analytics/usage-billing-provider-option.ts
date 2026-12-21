import type { UsageBillingSource, UsageLogProvider } from './usage-log-types'

export type UsageBillingProviderOption = {
  key: string
  provider: UsageLogProvider
  billing: UsageBillingSource
  label: string
  detail: string | null
}

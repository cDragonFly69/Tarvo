export type UsageLogProvider = 'claude' | 'codex' | 'opencode' | 'muse' | 'antigravity'

/** How the provider was paid for: an account subscription or an API channel/API key. */
export type UsageBillingSource = 'subscription' | 'api'

/** Input excludes cache reads/writes; null means the runtime did not report that measurement. */
export type UsageLogEntry = {
  id: string
  provider: UsageLogProvider
  sessionId: string
  timestamp: string
  model: string | null
  /** Optional provider/API source label (e.g. CC Switch provider, Antigravity profile, Tavro). */
  source?: string | null
  /** Optional account identity (e.g. signed-in account label or email) when known. */
  account?: string | null
  /** Optional explicit billing classification recorded with the usage event. */
  billing?: UsageBillingSource | null
  inputTokens: number | null
  outputTokens: number | null
  cachedInputTokens: number | null
  cacheWriteTokens: number | null
  totalTokens: number | null
  costUsd: number | null
}

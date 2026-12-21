export type NativeChatProviderRetryAttempt = {
  attempt?: number
  maxRetries?: number
  status?: number
  error?: string
  cause?: string
}

/** A retry run collapsed out of transient rows before a failure or a recovered reply. */
export type NativeChatProviderRetrySummary = {
  count: number
  attempts: NativeChatProviderRetryAttempt[]
}

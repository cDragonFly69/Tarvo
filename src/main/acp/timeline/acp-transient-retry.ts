import type { ProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-event'
import type { AcpPromptTurns } from './acp-prompt-turns'
import type { AcpTurnFailures } from './acp-turn-failures'

type RetrySource = { prompts: AcpPromptTurns; failures: AcpTurnFailures }

/** Transient transport cause when this prompt failed before any tool call or reply output. */
export function acpTransientRetryCause(
  source: RetrySource,
  clientMessageId: string
): string | undefined {
  const turn = source.prompts.retryableTurn(clientMessageId)
  return turn ? source.failures.transientRetryCause(turn) : undefined
}

/** Clear the turn's failed state and revise its row into a retrying warning before resending. */
export function acpBeginTransientRetry(
  source: RetrySource,
  clientMessageId: string,
  attempt: number,
  maxRetries: number,
  cause: string
): ProviderTimelineEvent[] {
  const turn = source.prompts.retryableTurn(clientMessageId)
  return turn ? source.failures.beginTransientRetry(turn, attempt, maxRetries, cause) : []
}

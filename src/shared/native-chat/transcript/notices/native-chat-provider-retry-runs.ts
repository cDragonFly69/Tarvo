// Keep every retry in the journal, draw only each agent run's latest retry while it is running,
// and fold the run's count into the failure row when it ends, or drop it when the reply recovers.

import { agentJournalItemSubagentId } from '../../../agent-session/journal/agent-session-journal-producer'
import type { NativeChatMessage, NativeChatTextBlock } from '../../native-chat-types'
import type {
  NativeChatProviderRetryAttempt,
  NativeChatProviderRetrySummary
} from '../../native-chat-provider-retry'
import { isNativeChatContextClear } from '../../../agent-session/conversation-context/agent-session-context-clear'

export function isNativeChatProviderRetryRow(message: NativeChatMessage): boolean {
  const block = message.blocks.length === 1 ? message.blocks[0] : undefined
  return (
    message.role === 'system' &&
    block?.type === 'text' &&
    block.failure?.kind === 'providerRetrying'
  )
}

type ProviderRetryRun = {
  drawnIndex: number
  rows: number
  maxAttempt: number
  attempts: NativeChatProviderRetryAttempt[]
}

function retryAttemptOf(message: NativeChatMessage): NativeChatProviderRetryAttempt {
  const block = message.blocks.length === 1 ? message.blocks[0] : undefined
  if (block?.type !== 'text') {
    return {}
  }
  const retry = block.failure?.retry
  return {
    ...(retry?.attempt !== undefined ? { attempt: retry.attempt } : {}),
    ...(retry?.maxRetries !== undefined ? { maxRetries: retry.maxRetries } : {}),
    ...(retry?.status !== undefined ? { status: retry.status } : {}),
    ...(retry?.error !== undefined ? { error: retry.error } : {}),
    ...(retry?.cause !== undefined ? { cause: retry.cause } : {})
  }
}

function summarizeRetryRun(run: ProviderRetryRun): NativeChatProviderRetrySummary {
  return {
    count: run.maxAttempt > 0 ? run.maxAttempt : run.rows,
    attempts: run.attempts
  }
}

function isFailureTextBlock(block: NativeChatTextBlock): boolean {
  if (block.failure && block.failure.kind !== 'providerRetrying') {
    return true
  }
  return block.tone === 'error' || block.tone === 'failure'
}

function withProviderRetrySummary(
  message: NativeChatMessage,
  summary: NativeChatProviderRetrySummary
): NativeChatMessage {
  let attached = false
  const blocks = message.blocks.map((block) => {
    if (attached || block.type !== 'text' || !isFailureTextBlock(block)) {
      return block
    }
    attached = true
    const existing = block.providerRetry
    return {
      ...block,
      providerRetry: existing
        ? {
            count: Math.max(existing.count, summary.count),
            attempts: [...existing.attempts, ...summary.attempts]
          }
        : summary
    }
  })
  return attached ? { ...message, blocks } : message
}

export function collapseProviderRetryRuns(
  messages: readonly NativeChatMessage[]
): readonly NativeChatMessage[] {
  if (!messages.some(isNativeChatProviderRetryRow)) {
    return messages
  }
  // Each agent's open run, as the index of its latest row in `drawn`.
  const openRuns = new Map<string | null, ProviderRetryRun>()
  const drawn: (NativeChatMessage | null)[] = []
  for (const message of messages) {
    if (isNativeChatContextClear(message)) {
      for (const run of openRuns.values()) {
        drawn[run.drawnIndex] = null
      }
      openRuns.clear()
    }
    if (!isNativeChatProviderRetryRow(message)) {
      const agent = agentJournalItemSubagentId(message)
      const open = openRuns.get(agent)
      if (open) {
        openRuns.delete(agent)
        drawn[open.drawnIndex] = null
        drawn.push(
          isFailureTextBlockNotice(message)
            ? withProviderRetrySummary(message, summarizeRetryRun(open))
            : message
        )
      } else {
        drawn.push(message)
      }
      continue
    }
    const agent = agentJournalItemSubagentId(message)
    const attempt = retryAttemptOf(message)
    const previous = openRuns.get(agent)
    if (previous) {
      drawn[previous.drawnIndex] = null
      previous.rows += 1
      previous.maxAttempt = Math.max(previous.maxAttempt, attempt.attempt ?? 0)
      previous.attempts.push(attempt)
    }
    openRuns.set(agent, {
      drawnIndex: drawn.length,
      rows: previous ? previous.rows : 1,
      maxAttempt: previous ? previous.maxAttempt : (attempt.attempt ?? 0),
      attempts: previous ? previous.attempts : [attempt]
    })
    drawn.push(message)
  }
  return drawn.filter((message) => message !== null)
}

function isFailureTextBlockNotice(message: NativeChatMessage): boolean {
  return (
    message.role === 'system' &&
    message.blocks.some((block) => block.type === 'text' && isFailureTextBlock(block))
  )
}

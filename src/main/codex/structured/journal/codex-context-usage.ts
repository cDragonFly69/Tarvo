import type { AgentSessionContextUsage } from '../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { parseAgentJournalItemKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { writeAgentJournalTurnRow } from '../../../native-chat/agent-session-timeline/agent-journal-turn-row-revision'
import type { StructuredAgentSessionEventSink } from '../../../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'
import { readRecord } from '../../app-server/codex-item-field-readers'
import type { CodexJournalActiveTurns } from './codex-structured-journal-translation-turn-state'
import { readCodexTurnId } from '../../app-server/codex-structured-thread-facts'
import type { CodexRowAttribution } from '../background-work/codex-subagent-linkage'
import type { AgentSessionTurnUsage } from '../../../../shared/agent-session/conversation-context/agent-session-turn-usage'

function positiveCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

// last.totalTokens measures context, including after compaction; total is cumulative thread spend.
export function readCodexContextUsage(
  params: unknown,
  capturedAt: number
): AgentSessionContextUsage | null {
  const usage = readRecord(readRecord(params).tokenUsage)
  const last = readRecord(usage.last)
  // Every request reads at least the instructions, so zero is no measurement.
  let usedTokens = positiveCount(last.totalTokens)
  if (usedTokens === null) {
    return null
  }
  const inputTokens = positiveCount(last.inputTokens) ?? 0
  const cachedInputTokens = positiveCount(last.cachedInputTokens) ?? 0
  const outputTokens = positiveCount(last.outputTokens) ?? 0
  if (cachedInputTokens > inputTokens && usedTokens <= inputTokens + outputTokens) {
    usedTokens += cachedInputTokens
  }
  const windowTokens = positiveCount(usage.modelContextWindow)
  if (windowTokens === null) {
    // The reading the journal already holds may be measured against another model's window.
    return { used: { kind: 'unknown', capturedAt } }
  }
  return {
    used: {
      kind: 'report',
      // The frame names no model.
      model: 'unknown',
      usedTokens,
      windowTokens,
      percentage: Math.round((usedTokens / windowTokens) * 100),
      categories: [],
      capturedAt
    }
  }
}

/** Resume can replay usage without an open turn; attach it to the newest row then. */
export function recordCodexContextUsage(input: {
  sink: StructuredAgentSessionEventSink
  activeTurns: Pick<CodexJournalActiveTurns, 'current' | 'has'>
  attributionFor: CodexRowAttribution
  threadId: string
  params: unknown
  capturedAt: number
  tokenUsage?: AgentSessionTurnUsage | null
}): void {
  const contextUsage = readCodexContextUsage(input.params, input.capturedAt)
  if (!contextUsage && !input.tokenUsage) {
    return
  }
  const turnId = readCodexTurnId(input.params) ?? input.activeTurns.current(input.threadId)
  const openTurnId = turnId && input.activeTurns.has(input.threadId, turnId) ? turnId : null
  const scope = openTurnId ? input.attributionFor(input.threadId, openTurnId).turnScope : null
  const identity = scope?.kind === 'turn' ? parseAgentJournalItemKey(scope.turnItemId) : null
  writeAgentJournalTurnRow(
    input.sink,
    identity ? { identity } : { newest: true },
    contextUsage ? { contextUsage } : {},
    { publish: true }
  )
  // Spending must name its turn; a delayed frame must never become a newer turn's bill.
  const namedTurn = readCodexTurnId(input.params)
  const spendingScope = namedTurn ? input.attributionFor(input.threadId, namedTurn).turnScope : null
  const spendingIdentity =
    spendingScope?.kind === 'turn' ? parseAgentJournalItemKey(spendingScope.turnItemId) : null
  if (input.tokenUsage && spendingIdentity) {
    writeAgentJournalTurnRow(
      input.sink,
      { identity: spendingIdentity },
      { tokenUsage: input.tokenUsage },
      { publish: true }
    )
  }
}

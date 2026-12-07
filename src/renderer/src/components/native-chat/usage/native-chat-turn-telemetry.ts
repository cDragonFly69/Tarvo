import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import { isRootAgentJournalItem } from '../../../../../shared/agent-session/journal/agent-session-journal-producer'
import { contextTokensFromUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { readAgentJournalTurn } from '../../../../../shared/agent-session/lifecycle/records/agent-session-turn-record'

export type NativeChatTurnTelemetry = {
  cacheReadTokens: number
  cacheHitPercent: number | null
  outputTokens: number
  durationMs: number | null
  tokensPerSecond: number | null
}

/** Resolves the latest root turn's cache read tokens and output throughput (tok/s). */
export function selectLatestTurnTelemetry(
  items: readonly AgentJournalRenderItem[]
): NativeChatTurnTelemetry | null {
  let latestSequence = -1
  let latest: NativeChatTurnTelemetry | null = null

  for (const item of items) {
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    const turn = readAgentJournalTurn(item.body)
    if (!turn) {
      continue
    }
    const tokens =
      (item.body.kind === 'turn' ? item.body.tokenUsage?.tokens : undefined) ??
      (turn.contextUsage?.used?.kind === 'estimate' ? turn.contextUsage.used.usage : undefined)
    if (!tokens) {
      continue
    }
    if (item.sequence < latestSequence) {
      continue
    }
    latestSequence = item.sequence

    const totalInput = contextTokensFromUsage(tokens)
    const cacheReadTokens = Math.max(0, tokens.cacheReadInputTokens)
    const cacheHitPercent =
      totalInput > 0 ? Math.min(100, Math.round((cacheReadTokens / totalInput) * 100)) : null

    const rawDurationMs =
      typeof turn.durationMs === 'number' && Number.isFinite(turn.durationMs) && turn.durationMs > 0
        ? turn.durationMs
        : typeof turn.startedAt === 'number' &&
            typeof turn.completedAt === 'number' &&
            turn.completedAt > turn.startedAt
          ? turn.completedAt - turn.startedAt
          : null

    const outputTokens = Math.max(0, tokens.outputTokens)
    const tokensPerSecond =
      outputTokens > 0 && rawDurationMs !== null && rawDurationMs >= 100
        ? outputTokens / (rawDurationMs / 1000)
        : null

    latest = {
      cacheReadTokens,
      cacheHitPercent,
      outputTokens,
      durationMs: rawDurationMs,
      tokensPerSecond
    }
  }

  return latest
}

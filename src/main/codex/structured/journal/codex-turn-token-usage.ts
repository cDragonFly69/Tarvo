import type { AgentSessionTokenUsage } from '../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import type { AgentSessionTurnUsage } from '../../../../shared/agent-session/conversation-context/agent-session-turn-usage'
import { readRecord } from '../../app-server/codex-item-field-readers'

const KEYS = [
  'inputTokens',
  'cacheCreationInputTokens',
  'cacheReadInputTokens',
  'outputTokens'
] as const
type Metadata = Pick<AgentSessionTurnUsage, 'model' | 'provider'>

function isTokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function readCodexTokenCounts(value: unknown): AgentSessionTokenUsage | null {
  const row = readRecord(value)
  const { inputTokens, cachedInputTokens, outputTokens } = row
  const cacheWriteInputTokens = row.cacheWriteInputTokens ?? 0
  if (
    !isTokenCount(inputTokens) ||
    !isTokenCount(cachedInputTokens) ||
    !isTokenCount(outputTokens) ||
    !isTokenCount(cacheWriteInputTokens)
  ) {
    return null
  }
  if (cachedInputTokens > inputTokens) {
    // Non-inclusive providers (e.g. CC Switch) report uncached input in inputTokens and cache read separately.
    const cacheReadInputTokens =
      cacheWriteInputTokens <= cachedInputTokens
        ? cachedInputTokens - cacheWriteInputTokens
        : cachedInputTokens
    return {
      inputTokens,
      cacheCreationInputTokens: cacheWriteInputTokens,
      cacheReadInputTokens,
      outputTokens
    }
  }
  if (cacheWriteInputTokens > cachedInputTokens) {
    return null
  }
  return {
    inputTokens: inputTokens - cachedInputTokens,
    cacheCreationInputTokens: cacheWriteInputTokens,
    cacheReadInputTokens: cachedInputTokens - cacheWriteInputTokens,
    outputTokens
  }
}

function subtract(
  total: AgentSessionTokenUsage,
  baseline: AgentSessionTokenUsage
): AgentSessionTokenUsage | null {
  if (KEYS.some((key) => total[key] < baseline[key])) {
    return null
  }
  return {
    inputTokens: total.inputTokens - baseline.inputTokens,
    cacheCreationInputTokens: total.cacheCreationInputTokens - baseline.cacheCreationInputTokens,
    cacheReadInputTokens: total.cacheReadInputTokens - baseline.cacheReadInputTokens,
    outputTokens: total.outputTokens - baseline.outputTokens
  }
}

/** Only an observed start proves a full turn. Duplicate cumulative frames cannot inflate its spend. */
export class CodexTurnTokenUsage {
  private latest: AgentSessionTokenUsage | null = null
  private turn: { id: string; baseline: AgentSessionTokenUsage | null; metadata: Metadata } | null =
    null

  start(id: string, metadata: Metadata): void {
    if (this.turn?.id !== id) {
      this.turn = { id, baseline: this.latest, metadata }
    }
  }

  read(params: unknown): AgentSessionTurnUsage | null {
    const root = readRecord(params)
    // A late frame from a previous turn must not change the current cumulative baseline.
    if (this.turn && this.turn.id !== root.turnId) {
      return null
    }
    const usage = readRecord(root.tokenUsage)
    const total = readCodexTokenCounts(usage.total)
    const last = readCodexTokenCounts(usage.last)
    if (!total || !last) {
      return null
    }
    if (this.latest && !subtract(total, this.latest)) {
      const metadata = this.turn?.metadata
      this.turn = null
      return { scope: 'last-request', tokens: last, ...metadata }
    }
    this.latest = total
    const turn = this.turn?.id === root.turnId ? this.turn : null
    if (!turn) {
      return { scope: 'last-request', tokens: last }
    }
    const baseline = turn.baseline ?? subtract(total, last)
    if (!baseline) {
      return { scope: 'last-request', tokens: last, ...turn.metadata }
    }
    const tokens = subtract(total, baseline)
    if (!tokens) {
      this.turn = null
      return { scope: 'last-request', tokens: last, ...turn.metadata }
    }
    this.turn = { ...turn, baseline }
    return { scope: 'turn', tokens, ...turn.metadata }
  }
}

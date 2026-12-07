import { contextTokensFromUsage } from './agent-session-context-usage'
import { isAgentSessionContextClear } from './agent-session-context-clear'
import type { StructuredAgentContextUsage } from './structured-agent-session-context-usage'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { readAgentJournalTurn } from '../lifecycle/records/agent-session-turn-record'

// Advisory margins only; providers retain their own compaction policy.
const ADVICE_USED_FRACTION = 0.8
const CRITICAL_USED_FRACTION = 0.95
const GROWTH_MIN_USED_FRACTION = 0.5
const REMIND_GROWTH_FRACTION = 0.1

export type AgentSessionCompactionAdvice = {
  usedTokens: number
  windowTokens: number
  boundaryTokens: number
  boundary: 'automatic' | 'window'
  reason: 'near-limit' | 'growth'
  critical: boolean
  capturedAt: number
  estimated: boolean
}

export type AgentSessionCompactionDismissal = {
  advice: AgentSessionCompactionAdvice
  contextSequence: number
}

/** A fresh, measured window is required; an unknown threshold never becomes an official one. */
export function agentSessionCompactionAdvice(
  usage: StructuredAgentContextUsage | null,
  recentGrowth = 0
): AgentSessionCompactionAdvice | null {
  if (
    !usage ||
    !Number.isFinite(usage.usedTokens) ||
    usage.usedTokens <= 0 ||
    !Number.isFinite(usage.windowTokens) ||
    usage.windowTokens <= 0 ||
    !Number.isFinite(usage.capturedAt) ||
    !usage.capturedAt ||
    usage.capturedAt <= 0
  ) {
    return null
  }
  const automatic = usage.autoCompactAtTokens
  const hasAutomatic =
    automatic !== undefined &&
    Number.isFinite(automatic) &&
    automatic > 0 &&
    automatic <= usage.windowTokens
  const boundaryTokens = hasAutomatic ? automatic : usage.windowTokens
  const near = usage.usedTokens >= boundaryTokens * ADVICE_USED_FRACTION
  const growing =
    Number.isFinite(recentGrowth) &&
    recentGrowth > 0 &&
    usage.usedTokens >= boundaryTokens * GROWTH_MIN_USED_FRACTION &&
    usage.usedTokens + recentGrowth >= boundaryTokens
  if (!near && !growing) {
    return null
  }
  return {
    usedTokens: usage.usedTokens,
    windowTokens: usage.windowTokens,
    boundaryTokens,
    boundary: hasAutomatic ? 'automatic' : 'window',
    reason: near ? 'near-limit' : 'growth',
    critical: usage.usedTokens >= boundaryTokens * CRITICAL_USED_FRACTION,
    capturedAt: usage.capturedAt,
    estimated: usage.estimated
  }
}

/** A dismissal survives remounts and new readings until meaningful growth or a new risk band. */
export function isAgentSessionCompactionAdviceDismissed(
  advice: AgentSessionCompactionAdvice,
  contextSequence: number,
  dismissal: AgentSessionCompactionDismissal | undefined
): boolean {
  if (!dismissal || contextSequence > dismissal.contextSequence) {
    return false
  }
  const previous = dismissal.advice
  return (
    advice.windowTokens === previous.windowTokens &&
    advice.boundaryTokens === previous.boundaryTokens &&
    (!advice.critical || previous.critical) &&
    advice.usedTokens < previous.usedTokens + advice.boundaryTokens * REMIND_GROWTH_FRACTION
  )
}

/** Read only turn facts; prose and cumulative billing cannot predict context growth. */
export function agentSessionCompactionEvidence(
  items: readonly AgentJournalRenderItem[],
  current: StructuredAgentContextUsage | null,
  contextFloor = 0
): { contextSequence: number; recentGrowth: number; currentUsageIsFresh: boolean } {
  let contextSequence = contextFloor
  let contextChangedAt = 0
  let previous: { at: number; tokens: number } | null = null
  for (const item of items) {
    if (item.sequence <= contextFloor) {
      continue
    }
    if (
      isAgentSessionContextClear(item.body) ||
      (item.body.kind === 'status' &&
        (item.body.presentation === 'compaction' || item.body.modelSelection !== undefined))
    ) {
      contextSequence = item.sequence
      contextChangedAt = Math.max(contextChangedAt, item.observedAt)
      previous = null
      continue
    }
    const facts = readAgentJournalTurn(item.body)?.contextUsage
    const used = facts?.used
    if (
      used?.kind === 'unknown' ||
      (facts?.window && facts.window.tokens !== current?.windowTokens) ||
      (used?.kind === 'report' && used.windowTokens !== current?.windowTokens)
    ) {
      contextSequence = item.sequence
      contextChangedAt = Math.max(contextChangedAt, used?.capturedAt ?? item.observedAt)
      previous = null
      continue
    }
    if (
      !current?.capturedAt ||
      !used ||
      used.capturedAt >= current.capturedAt ||
      (previous && used.capturedAt <= previous.at)
    ) {
      continue
    }
    previous = {
      at: used.capturedAt,
      tokens: used.kind === 'report' ? used.usedTokens : contextTokensFromUsage(used.usage)
    }
  }
  return {
    contextSequence,
    currentUsageIsFresh: !!current?.capturedAt && current.capturedAt >= contextChangedAt,
    recentGrowth: current && previous ? Math.max(0, current.usedTokens - previous.tokens) : 0
  }
}

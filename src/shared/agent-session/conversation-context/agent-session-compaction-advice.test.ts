import { describe, expect, it } from 'vitest'
import {
  agentSessionCompactionAdvice,
  agentSessionCompactionEvidence,
  isAgentSessionCompactionAdviceDismissed
} from './agent-session-compaction-advice'
import {
  selectStructuredAgentContextUsage,
  type StructuredAgentContextUsage
} from './structured-agent-session-context-usage'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'

const usage: StructuredAgentContextUsage = {
  usedTokens: 150_000,
  windowTokens: 200_000,
  autoCompactAtTokens: 180_000,
  capturedAt: 20,
  percentage: 75,
  estimated: false,
  categories: []
}

function turn(sequence: number, usedTokens: number): AgentJournalRenderItem {
  return {
    itemId: `turn-${sequence}`,
    revision: 1,
    sequence,
    observedAt: sequence,
    body: {
      kind: 'turn',
      turnId: `turn-${sequence}`,
      state: 'completed',
      contextUsage: {
        used: {
          kind: 'report',
          model: 'fixture-model',
          usedTokens,
          windowTokens: 200_000,
          autoCompactAtTokens: 180_000,
          percentage: Math.round((usedTokens / 200_000) * 100),
          capturedAt: sequence,
          categories: []
        }
      }
    }
  }
}

describe('context advice boundaries and dismissal state', () => {
  it('retains provider thresholds and uses fresh context facts without shrinking capacity', () => {
    const projected = selectStructuredAgentContextUsage([turn(20, 150_000)])
    expect(projected).toEqual(usage)
    expect(agentSessionCompactionAdvice(projected)).toEqual({
      usedTokens: 150_000,
      windowTokens: 200_000,
      boundaryTokens: 180_000,
      boundary: 'automatic',
      reason: 'near-limit',
      critical: false,
      capturedAt: 20,
      estimated: false
    })
    expect(agentSessionCompactionAdvice({ ...usage, autoCompactAtTokens: undefined })).toBeNull()
    expect(agentSessionCompactionAdvice(null)).toBeNull()
    expect(agentSessionCompactionAdvice({ ...usage, capturedAt: undefined })).toBeNull()
    expect(agentSessionCompactionAdvice({ ...usage, usedTokens: Number.NaN })).toBeNull()
  })

  it('retains dismissals through new readings, but releases them for growth and context resets', () => {
    const advice = agentSessionCompactionAdvice(usage)!
    const dismissed = { advice, contextSequence: 4 }
    expect(
      isAgentSessionCompactionAdviceDismissed({ ...advice, capturedAt: 25 }, 4, dismissed)
    ).toBe(true)
    expect(
      isAgentSessionCompactionAdviceDismissed({ ...advice, usedTokens: 167_999 }, 4, dismissed)
    ).toBe(true)
    expect(
      isAgentSessionCompactionAdviceDismissed({ ...advice, usedTokens: 168_000 }, 4, dismissed)
    ).toBe(false)
    expect(
      isAgentSessionCompactionAdviceDismissed({ ...advice, critical: true }, 4, dismissed)
    ).toBe(false)
    expect(isAgentSessionCompactionAdviceDismissed(advice, 5, dismissed)).toBe(false)
    expect(
      isAgentSessionCompactionAdviceDismissed({ ...advice, boundaryTokens: 200_000 }, 4, dismissed)
    ).toBe(false)
  })

  it('measures growth only within a context epoch and waits for fresh usage after compaction', () => {
    const current = { ...usage, usedTokens: 120_000, percentage: 60 }
    const items = [turn(10, 40_000), turn(20, 120_000)]
    expect(agentSessionCompactionEvidence(items, current)).toEqual({
      contextSequence: 0,
      recentGrowth: 80_000,
      currentUsageIsFresh: true
    })
    expect(agentSessionCompactionAdvice(current, 80_000)?.reason).toBe('growth')
    expect(agentSessionCompactionAdvice(current, 0)).toBeNull()
    const compacted: AgentJournalRenderItem = {
      itemId: 'compacted',
      revision: 1,
      sequence: 15,
      observedAt: 15,
      body: { kind: 'status', presentation: 'compaction', text: 'Context compacted' }
    }
    expect(agentSessionCompactionEvidence([items[0], compacted, items[1]], current)).toEqual({
      contextSequence: 15,
      recentGrowth: 0,
      currentUsageIsFresh: true
    })
    const unknown = {
      ...turn(30, 0),
      body: {
        kind: 'turn' as const,
        turnId: 'compact',
        state: 'completed' as const,
        contextUsage: { used: { kind: 'unknown' as const, capturedAt: 30 } }
      }
    }
    expect(selectStructuredAgentContextUsage([...items, unknown])).toBeNull()
    expect(agentSessionCompactionEvidence([...items, unknown], current)).toEqual({
      contextSequence: 30,
      recentGrowth: 0,
      currentUsageIsFresh: false
    })
    const laterCompaction = { ...compacted, sequence: 35, observedAt: 35 }
    expect(
      agentSessionCompactionEvidence([...items, laterCompaction], current).currentUsageIsFresh
    ).toBe(false)
    expect(
      agentSessionCompactionEvidence([...items, laterCompaction], { ...current, capturedAt: 40 })
        .currentUsageIsFresh
    ).toBe(true)
  })
})

import type { AgentJournalRenderItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'

export const composerUsageFixture: readonly AgentJournalRenderItem[] = [
  {
    itemId: 'demo-turn',
    sequence: 1,
    revision: 1,
    observedAt: 1,
    body: {
      kind: 'turn',
      turnId: 'demo-turn',
      state: 'completed',
      durationMs: 10000,
      tokenUsage: {
        scope: 'turn',
        model: 'claude-sonnet-4-5',
        tokens: {
          inputTokens: 1600,
          cacheCreationInputTokens: 600,
          cacheReadInputTokens: 24800,
          outputTokens: 684
        }
      }
    }
  }
]

import type { AgentJournalRenderItem } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../src/shared/native-chat/native-chat-types'

export type ToolCallFixture = {
  running: NativeChatMessage
  done: NativeChatMessage
}

export function buildHistoryPrefix(count = 100): NativeChatMessage[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `history-${index}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    timestamp: index,
    source: 'transcript' as const,
    journalPosition: { sequence: index + 1, index: 0 },
    blocks: [{ type: 'text' as const, text: `Historical turn ${index}` }]
  }))
}

export function buildActiveHead(): NativeChatMessage {
  return {
    id: 'active-head',
    role: 'assistant',
    timestamp: 10_000,
    source: 'transcript',
    journalPosition: { sequence: 10_001, index: 0 },
    blocks: [{ type: 'text', text: 'Working on the task' }]
  }
}

export function buildToolCalls(count: number): ToolCallFixture[] {
  return Array.from({ length: count }, (_, index) => {
    const callId = `call-${index}`
    const call: NativeChatBlock = {
      type: 'tool-call',
      name: 'Read',
      input: { path: `/workspace/file-${index}.ts` },
      callId,
      state: 'running'
    }
    const running: NativeChatMessage = {
      id: `tool-${index}`,
      role: 'assistant',
      timestamp: 20_000 + index,
      source: 'transcript',
      journalPosition: { sequence: 10_002 + index, index: 0 },
      blocks: [call]
    }
    const done: NativeChatMessage = {
      ...running,
      blocks: [
        { ...call, state: 'completed' },
        {
          type: 'tool-result',
          output: `read ${index}: ${'line\n'.repeat(3)}done`,
          callId
        }
      ]
    }
    return { running, done }
  })
}

export function criticalFixtures(): {
  name: string
  message: NativeChatMessage
  journal: AgentJournalRenderItem
}[] {
  const base = {
    id: 'critical',
    timestamp: 1,
    source: 'transcript' as const,
    blocks: [] as NativeChatBlock[]
  }
  return [
    {
      name: 'confirmation',
      message: {
        ...base,
        id: 'confirmation',
        role: 'assistant',
        blocks: [{ type: 'tool-call', name: 'AskUserQuestion', input: {}, callId: 'ask' }]
      },
      journal: {
        itemId: 'question-1',
        revision: 1,
        sequence: 1,
        observedAt: 1,
        body: {
          kind: 'question' as const,
          question: 'Deploy now?',
          options: [],
          resolution: {
            state: 'pending' as const,
            selectedOptionId: null,
            resolvedBy: null,
            resolvedAt: null
          }
        }
      }
    },
    {
      name: 'permission',
      message: {
        ...base,
        id: 'permission',
        role: 'assistant',
        blocks: [{ type: 'tool-call', name: 'PermissionRequest', input: {}, callId: 'perm' }]
      },
      journal: {
        itemId: 'approval-1',
        revision: 1,
        sequence: 2,
        observedAt: 2,
        body: {
          kind: 'approval' as const,
          title: 'Run command?',
          detail: null,
          options: [],
          resolution: {
            state: 'pending' as const,
            selectedOptionId: null,
            resolvedBy: null,
            resolvedAt: null
          }
        }
      }
    },
    {
      name: 'cancel',
      message: {
        ...base,
        id: 'cancel',
        role: 'system',
        blocks: [{ type: 'text', text: 'Conversation interrupted' }]
      },
      journal: {
        itemId: 'turn-1',
        revision: 2,
        sequence: 3,
        observedAt: 3,
        body: { kind: 'turn' as const, turnId: 'turn-1', state: 'interrupted' as const }
      }
    },
    {
      name: 'error',
      message: {
        ...base,
        id: 'error',
        role: 'assistant',
        blocks: [{ type: 'tool-result', output: 'permission denied', isError: true, callId: 'e' }]
      },
      journal: {
        itemId: 'tool-1',
        revision: 2,
        sequence: 4,
        observedAt: 4,
        body: {
          kind: 'tool-call' as const,
          name: 'Bash',
          input: {},
          state: 'failed' as const,
          callId: 'e'
        }
      }
    }
  ]
}

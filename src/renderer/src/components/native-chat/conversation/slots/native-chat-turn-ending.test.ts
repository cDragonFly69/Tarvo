import { describe, expect, it } from 'vitest'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../shared/native-chat/native-chat-types'
import type { AgentTurnOutcome } from '../../../../../../shared/agent-status/lifecycle/agent-turn-outcome'
import { agentJournalItemKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { structuredAgentSessionStopNoteIdentity } from '../../../../../../shared/agent-session/view/structured-agent-session-stop-note-identity'
import { buildNativeChatTranscriptSlots } from './native-chat-transcript-slots'

const row = (
  id: string,
  role: NativeChatMessage['role'],
  blocks: NativeChatBlock[]
): NativeChatMessage => ({ id, role, source: 'transcript', timestamp: 1, blocks })
const say = (id: string, text: string) => row(id, 'assistant', [{ type: 'text', text }])
const run = (id: string) =>
  row(id, 'assistant', [
    { type: 'tool-call', callId: id, name: 'bash', input: { command: id }, state: 'completed' },
    { type: 'tool-result', callId: id, output: 'ok' }
  ])
const stopNoteId = agentJournalItemKey(structuredAgentSessionStopNoteIdentity('s'))
const diff = { files: [], added: 1, removed: 1, truncated: false }

function turn(rows: NativeChatMessage[], verdict: AgentTurnOutcome | 'running') {
  const messages = [row('u', 'user', [{ type: 'text', text: 'go' }]), ...rows]
  const live = verdict === 'running'
  const status = { startedAt: 1, thinking: false, workedSeconds: live ? null : 24 }
  return buildNativeChatTranscriptSlots({
    messages,
    turnKeys: messages.map(() => 'u'),
    liveTurnKey: live ? 'u' : undefined,
    receipts: new Map(),
    turnStatuses: {
      active: live ? status : null,
      completedByTurn: live ? {} : { u: { ...status, verdict } }
    },
    turnDiffs: new Map([['u', diff]]),
    expandedTurnKeys: new Set(),
    isWorking: live,
    lifecycleWorking: false
  }).flatMap((slot) => (slot.kind === 'message' ? [slot] : []))
}
const drawn = (slots: ReturnType<typeof turn>) =>
  slots.filter((slot) => slot.drawsMessage).map((slot) => slot.message.id)

describe('how a turn ends', () => {
  it('leaves a finished turn its answer, with its steps summed up and its files last', () => {
    const slots = turn([say('a', 'Looking.'), run('t'), say('b', 'Fixed.')], 'success')
    expect(drawn(slots)).toEqual(['u', 'b'])
    expect(slots[0]).toMatchObject({ turnFolds: true, turnDiff: undefined })
    expect(slots[0]?.turnSteps).toHaveLength(2)
    expect(slots.at(-1)).toMatchObject({ turnDiff: diff })
  })

  it('keeps the steps of a stopped turn and says so once, at the end', () => {
    const note = row(stopNoteId, 'system', [{ type: 'text', text: 'Cancellation requested.' }])
    const slots = turn([say('a', 'Looking.'), run('t'), note], 'cancellation')
    expect(drawn(slots)).toEqual(['u', 'a', 't'])
    expect(slots.filter((slot) => slot.turnEnd)).toHaveLength(1)
    expect(slots.at(-1)?.turnEnd?.verdict).toBe('cancellation')
  })

  it('lets a failure that names its cause speak for itself', () => {
    const error = row('e', 'system', [{ type: 'text', text: '403', tone: 'error' }])
    expect(turn([run('t'), error], 'failure').some((slot) => slot.turnEnd)).toBe(false)
    expect(turn([run('t')], 'failure').at(-1)?.turnEnd?.verdict).toBe('failure')
  })

  it('folds nothing and lists no files while the turn runs', () => {
    const slots = turn([say('a', 'Looking.'), run('t')], 'running')
    expect(drawn(slots)).toEqual(['u', 'a', 't'])
    expect(slots.some((slot) => slot.turnDiff || slot.turnEnd || slot.turnFolds)).toBe(false)
  })
})

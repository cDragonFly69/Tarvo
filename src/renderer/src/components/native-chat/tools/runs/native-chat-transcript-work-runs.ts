// Combine calls/thoughts after slot selection so every intervening visible row ends the run.

import { agentJournalItemSubagentId } from '../../../../../../shared/agent-session/journal/agent-session-journal-producer'
import {
  nativeChatWorkRunMember,
  nativeChatWorkRunSpans,
  type NativeChatWorkRunRow
} from '../../../../../../shared/native-chat/transcript/folding/native-chat-work-run'
import {
  type NativeChatRowTypography,
  estimateNativeChatRowHeight,
  nativeChatRowContentMetrics,
  nativeChatWorkRunContentMetrics
} from '../../viewport/virtualization/native-chat-row-height-estimate'
import type {
  NativeChatMessageSlot,
  NativeChatTranscriptSlot
} from '../../conversation/slots/native-chat-transcript-slots'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'

function workRunRow(slot: NativeChatTranscriptSlot): NativeChatWorkRunRow {
  if (slot.kind !== 'message') {
    return { member: null, draws: true, scope: undefined }
  }
  return {
    member: slot.drawsMessage
      ? // The live line owns the open thought.
        nativeChatWorkRunMember(slot.message, slot.receipt !== undefined, false)
      : null,
    draws: true,
    scope: `${agentJournalItemSubagentId(slot.message)}:${slot.turnKey}`
  }
}

function workRunSlot(
  members: readonly NativeChatMessageSlot[],
  headIsLead: boolean,
  typography: NativeChatRowTypography | undefined
): NativeChatMessageSlot {
  const head = members[0]!
  const { turnDiff, turnTasks } = head
  const { openedPullRequests } = members.at(-1)!
  const liveReasoningId = members.find(
    (member) => member.liveReasoningId !== undefined
  )?.liveReasoningId
  return {
    ...head,
    workRun: members.map((member) => member.message),
    trailingRun: members.some((member) => member.trailingRun),
    ...(liveReasoningId === undefined ? {} : { liveReasoningId }),
    turnDiff,
    openedPullRequests,
    estimatedHeight: estimateNativeChatRowHeight(
      nativeChatWorkRunContentMetrics(
        nativeChatRowContentMetrics(head.message, typography),
        headIsLead
      ),
      {
        hasReceipt: false,
        hasStatus: head.status !== undefined,
        hasTurnDiff: turnDiff !== undefined,
        hasTurnTasks: turnTasks !== undefined,
        hasOpenedPullRequests: (openedPullRequests?.length ?? 0) > 0
      },
      typography
    )
  }
}

export function nativeChatTranscriptWorkRuns(
  slots: readonly NativeChatTranscriptSlot[],
  typography?: NativeChatRowTypography,
  groupThoughts = true
): NativeChatTranscriptSlot[] {
  const rows = slots.map(workRunRow)
  const runAt = new Map<number, NativeChatMessageSlot[]>()
  const joined = new Set<number>()
  for (const span of nativeChatWorkRunSpans(rows, groupThoughts)) {
    runAt.set(
      span[0]!,
      span.flatMap((index) => {
        const slot = slots[index]
        return slot?.kind === 'message' ? [slot] : []
      })
    )
    for (const index of span.slice(1)) {
      joined.add(index)
    }
  }
  const result: NativeChatTranscriptSlot[] = []
  const runCandidates: boolean[] = []
  for (const [index, slot] of slots.entries()) {
    const members = runAt.get(index)
    if (members) {
      result.push(workRunSlot(members, rows[index]?.member === 'lead', typography))
      runCandidates.push(true)
    } else if (!joined.has(index)) {
      result.push(slot)
      const member = rows[index]?.member
      runCandidates.push(member === 'tool' || member === 'lead')
    }
  }
  const lastRunByTurn = new Map<string, number>()
  for (const [index, slot] of result.entries()) {
    if (slot.kind === 'message' && slot.turnKey !== undefined && runCandidates[index]) {
      lastRunByTurn.set(slot.turnKey, index)
    }
  }
  return result.map((slot, index) =>
    slot.kind === 'message' &&
    slot.turnKey !== undefined &&
    runCandidates[index] &&
    lastRunByTurn.get(slot.turnKey) === index
      ? { ...slot, trailingWorkRun: true }
      : slot
  )
}

/** True while a non-Antigravity trailing work run is drawing its own merged summary row. */
export function nativeChatTranscriptShowsLiveWorkRun(
  slots: readonly NativeChatTranscriptSlot[],
  isAntigravity = false
): boolean {
  return (
    !isAntigravity &&
    slots.some(
      (slot) =>
        slot.kind === 'message' &&
        slot.trailingWorkRun === true &&
        slot.activeTurnIsWorking &&
        slot.trailingRun
    )
  )
}

/** Hide the tail line only for plain live activity; stopping and live thinking stay visible. */
export function nativeChatTranscriptHidesLiveLine(
  liveLine: Pick<NativeChatLiveLine, 'stopping' | 'reasoning'> | null,
  slots: readonly NativeChatTranscriptSlot[],
  isAntigravity = false
): boolean {
  return (
    liveLine !== null &&
    !liveLine.stopping &&
    liveLine.reasoning === null &&
    nativeChatTranscriptShowsLiveWorkRun(slots, isAntigravity)
  )
}

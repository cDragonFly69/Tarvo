import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../agent-session/journal/agent-session-journal-item-key'
import { agentJournalSubmissionProvenUnwritten } from '../../../agent-session/requests/agent-session-queued-submission'
import { dispatchWasWithdrawn } from '../../../agent-session/requests/structured-agent-session-dispatch-rejection'
import { isStructuredAgentSessionStopNote } from '../../../agent-session/view/structured-agent-session-stop-note-identity'
import { readAgentJournalTurn } from '../../../agent-session/lifecycle/records/agent-session-turn-record'
import { readAgentSessionFailureFact } from '../../../agent-session/failures/agent-session-failure'
import { isRootAgentJournalItem } from '../../../agent-session/journal/agent-session-journal-producer'
import {
  findInNativeChatTurn,
  latestNativeChatTurnSinceRequest
} from './native-chat-tavro-stop-cut'

export const NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE =
  'Continue the unfinished task from where you paused. First check whether the last action completed; do not repeat completed actions.'

/** Older retry cancellations wrote a thread note before recording their settled turn. */
function hasThreadStopBeforeTurn(
  items: readonly AgentJournalRenderItem[],
  turnId: string
): boolean {
  const end = items.findIndex((item) => item.itemId === turnId)
  for (let index = end - 1; index >= 0; index -= 1) {
    const item = items[index]!
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    if (
      readAgentJournalTurn(item.body) ||
      (item.body.kind === 'message' && item.body.role === 'user')
    ) {
      return false
    }
    if (
      item.turnScope?.kind === 'thread' &&
      isStructuredAgentSessionStopNote(item.itemId) &&
      item.body.kind === 'status'
    ) {
      return !item.body.failure
    }
  }
  return false
}

/** Manual stop before the provider opened a turn writes a thread-scoped stop note after any prior turn. */
function latestTrailingStoppedBeforeStartNote(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[]
): string | null {
  if (submissions.some((submission) => submission.dispatchState === 'pending')) {
    return null
  }
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    if (
      readAgentJournalTurn(item.body) ||
      (item.body.kind === 'message' && item.body.role === 'user')
    ) {
      return null
    }
    if (
      item.turnScope?.kind === 'thread' &&
      isStructuredAgentSessionStopNote(item.itemId) &&
      item.body.kind === 'status'
    ) {
      return !item.body.failure ? item.itemId : null
    }
  }
  return null
}

/** A user send manually stopped before handover without a separate stop note still leaves a resumable cut. */
function latestTrailingStoppedBeforeStartSend(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[]
): string | null {
  if (submissions.some((submission) => submission.dispatchState === 'pending')) {
    return null
  }
  const stoppedSends = new Set(
    submissions
      .filter(
        (send) =>
          (dispatchWasWithdrawn(send) && send.queuedMessageId === undefined) ||
          (send.dispatchState === 'rejected' &&
            send.handoverRecorded === true &&
            send.handedOverAt === undefined &&
            !send.rejection)
      )
      .map((send) => agentJournalSubmissionKey(send.clientMessageId))
  )
  if (stoppedSends.size === 0) {
    return null
  }
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    if (readAgentJournalTurn(item.body)) {
      return null
    }
    if (item.body.kind === 'message' && item.body.role === 'user') {
      return stoppedSends.has(item.itemId) ? item.itemId : null
    }
  }
  return null
}

/** Only a settled Stop or reserve pause offers Resume; proven unwritten refusals preserve it. */
export function latestNativeChatPausedTurn(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[]
): string | null {
  const refused = new Set(
    submissions
      .filter(
        (send) => send.dispatchState === 'rejected' && agentJournalSubmissionProvenUnwritten(send)
      )
      .map((send) => agentJournalSubmissionKey(send.clientMessageId))
  )
  const filteredItems = refused.size > 0 ? items.filter((item) => !refused.has(item.itemId)) : items
  const trailingStopNote = latestTrailingStoppedBeforeStartNote(filteredItems, submissions)
  if (trailingStopNote) {
    return trailingStopNote
  }
  const latest = latestNativeChatTurnSinceRequest(filteredItems, submissions)
  if (!latest) {
    return latestTrailingStoppedBeforeStartSend(items, submissions)
  }
  const turn = readAgentJournalTurn(latest.turnItem.body)
  if (turn?.state !== 'completed' && turn?.state !== 'interrupted') {
    return null
  }
  const stopped = findInNativeChatTurn(items, latest.turnItem.itemId, (item) => {
    if (!isRootAgentJournalItem(item) || item.body.kind !== 'status') {
      return null
    }
    const manual = isStructuredAgentSessionStopNote(item.itemId)
    const reserve = readAgentSessionFailureFact(item.body.failure)?.kind === 'usageReserveReached'
    const interrupted = latest.verdict === 'cancellation' || latest.verdict === 'interruption'
    return (manual && interrupted) || (reserve && (interrupted || latest.verdict === 'failure'))
      ? true
      : null
  })
  const cancelled = latest.verdict === 'cancellation'
  if (stopped || (cancelled && hasThreadStopBeforeTurn(items, latest.turnItem.itemId))) {
    return latest.turnItem.itemId
  }
  return latestTrailingStoppedBeforeStartSend(items, submissions)
}

function userMessageText(item: AgentJournalRenderItem): string | null {
  if (item.body.kind !== 'message' || item.body.role !== 'user') {
    return null
  }
  const text = item.body.blocks
    .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim()
  return text.length > 0 ? text : null
}

/**
 * When a user message was manually stopped before the provider opened a turn, the provider never
 * received it — Continue must send that stopped user message itself rather than a generic resume
 * prompt (which would continue an earlier completed turn instead).
 */
export function nativeChatPausedContinueText(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[],
  pausedTurn: string | null
): string {
  if (pausedTurn === null) {
    return NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE
  }
  const targetIndex = items.findIndex((item) => item.itemId === pausedTurn)
  if (targetIndex === -1) {
    return NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE
  }
  const target = items[targetIndex]!
  const directText = userMessageText(target)
  if (directText !== null) {
    return directText
  }
  if (
    target.turnScope?.kind === 'thread' &&
    isStructuredAgentSessionStopNote(target.itemId) &&
    target.body.kind === 'status' &&
    latestTrailingStoppedBeforeStartNote(items, submissions) === target.itemId
  ) {
    for (let index = targetIndex - 1; index >= 0; index -= 1) {
      const prior = items[index]!
      if (!isRootAgentJournalItem(prior)) {
        continue
      }
      if (readAgentJournalTurn(prior.body)) {
        break
      }
      const priorText = userMessageText(prior)
      if (priorText !== null) {
        return priorText
      }
    }
  }
  return NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE
}

import {
  AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
  readAgentSessionModelSelection,
  type AgentSessionModelSelection
} from '../../../agent-session/options/agent-session-model-selection'
import type { NativeChatBlock, NativeChatMessage, NativeChatRole } from '../../native-chat-types'
import { isNativeChatAutoContinueMessage } from '../continuation/native-chat-auto-continue-message'
import { isNativeChatCompactCommandMessage } from '../turns/native-chat-compact-turn'
import { nativeChatNoticeBlock } from './native-chat-notice'

type ModelSelectionRowCandidate = {
  role: NativeChatRole
  blocks: readonly NativeChatBlock[]
}

export function nativeChatRowModelSelection(
  message: ModelSelectionRowCandidate
): AgentSessionModelSelection | null {
  if (message.role !== 'system') {
    return null
  }
  const notice = nativeChatNoticeBlock(message.blocks)
  if (notice?.presentation !== AGENT_SESSION_MODEL_SELECTION_PRESENTATION) {
    return null
  }
  return readAgentSessionModelSelection(notice.modelSelection)
}

export function isNativeChatModelSelectionRow(message: ModelSelectionRowCandidate): boolean {
  return nativeChatRowModelSelection(message) !== null
}

function sameModelSelection(
  left: AgentSessionModelSelection,
  right: AgentSessionModelSelection
): boolean {
  return (
    left.model === right.model &&
    left.source === right.source &&
    (left.sourceName ?? undefined) === (right.sourceName ?? undefined) &&
    (left.effort ?? undefined) === (right.effort ?? undefined)
  )
}

/**
 * Show model-selection notices only once a following message or new turn is actually sent:
 * trailing unsent switches stay hidden, consecutive switches before a send collapse to the
 * final choice, and toggling back to the already-displayed selection stays hidden.
 */
export function hiddenNativeChatModelSelectionRows(
  messages: readonly NativeChatMessage[],
  {
    turnKeys,
    quiet
  }: {
    turnKeys: readonly (string | undefined)[]
    quiet?: { rows: ReadonlySet<number>; turns: ReadonlySet<string> }
  }
): Map<number, string> {
  const hidden = new Map<number, string>()
  const seenTurnKeys = new Set<string>()
  let pending: { index: number; id: string; selection: AgentSessionModelSelection }[] = []
  let lastShown: AgentSessionModelSelection | null = null

  const hideAllPending = (targetId: string): void => {
    for (const entry of pending) {
      hidden.set(entry.index, targetId)
    }
    pending = []
  }

  messages.forEach((message, index) => {
    const selection = nativeChatRowModelSelection(message)
    if (selection !== null) {
      pending.push({ index, id: message.id, selection })
      return
    }
    const turnKey = turnKeys[index]
    const notice = message.role === 'system' ? nativeChatNoticeBlock(message.blocks) : undefined
    if (notice?.presentation === 'context-cleared') {
      // Unsent switches before /clear must not surface above the clear divider.
      hideAllPending(message.id)
      return
    }
    const visibleDelivery =
      message.queued !== true &&
      message.unsent !== true &&
      !quiet?.rows.has(index) &&
      !isNativeChatCompactCommandMessage(message)
    const isSentUserMessage =
      visibleDelivery &&
      message.role === 'user' &&
      !message.automationRunNotStarted &&
      !isNativeChatAutoContinueMessage(message)
    const opensNewTurn =
      visibleDelivery &&
      turnKey !== undefined &&
      !seenTurnKeys.has(turnKey) &&
      message.role !== 'system'
    if (pending.length > 0 && (isSentUserMessage || opensNewTurn)) {
      const latest = pending.at(-1)!
      if (lastShown !== null && sameModelSelection(latest.selection, lastShown)) {
        hideAllPending(message.id)
      } else {
        for (const earlier of pending.slice(0, -1)) {
          hidden.set(earlier.index, latest.id)
        }
        lastShown = latest.selection
        pending = []
      }
    }
    if (turnKey !== undefined) {
      seenTurnKeys.add(turnKey)
    }
  })

  for (const entry of pending) {
    hidden.set(entry.index, entry.id)
  }
  return hidden
}

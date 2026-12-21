// Desktop/mobile share live-line visibility and disclosed reasoning so its block row hides exactly while the line presents it.

import {
  selectNativeChatLiveReasoning,
  type NativeChatLiveReasoning
} from './native-chat-reasoning-row'
import type {
  NativeChatBlock,
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../native-chat-types'
import { isRootAgentJournalItem } from '../../../agent-session/journal/agent-session-journal-producer'
import { selectActiveToolCall } from '../../tools/native-chat-tool-activity'
import { pairNativeChatToolResults } from '../../tools/native-chat-tool-pairing'
import { nativeChatRowRendersContent } from './native-chat-row-content'

/** The running tool call in the live turn, for the live activity preview and phase label. */
export type NativeChatLiveTool = {
  block: NativeChatToolCallBlock
  result?: NativeChatToolResultBlock
}

export type NativeChatLiveLine = {
  /** The turn is reasoning now; the label reads "Thinking" unless activity text outranks it. */
  thinking: boolean
  /** The person's Stop is ending the turn: the label reads "Stopping…" and discloses no block. */
  stopping: boolean
  activityText: string | null
  /** The open block the line discloses; its row draws nothing meanwhile. */
  reasoning: NativeChatLiveReasoning | null
  /** The latest tool call still running in the live turn, when it is the newest content. */
  activeTool?: NativeChatLiveTool | null
}

function isNativeChatToolBlock(block: NativeChatBlock): boolean {
  return block.type === 'tool-call' || block.type === 'tool-result'
}

export function selectNativeChatLiveTool(
  messages: readonly NativeChatMessage[],
  inLiveWorkingTurn: (index: number) => boolean
): NativeChatLiveTool | null {
  const blocks: NativeChatBlock[] = []
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (!message || !inLiveWorkingTurn(index)) {
      continue
    }
    if (message.role === 'user') {
      break
    }
    if (
      message.role === 'system' ||
      message.role === 'reasoning' ||
      !isRootAgentJournalItem(message)
    ) {
      continue
    }
    if (!message.blocks.some(isNativeChatToolBlock)) {
      if (nativeChatRowRendersContent(message.blocks)) {
        return null
      }
      continue
    }
    blocks.unshift(...message.blocks)
  }
  const call = selectActiveToolCall(blocks, { activeTurnIsWorking: true })
  if (!call) {
    return null
  }
  const { resultByCall } = pairNativeChatToolResults(blocks)
  const result = resultByCall.get(call)
  return result === undefined ? { block: call } : { block: call, result }
}

export function nativeChatLiveLine(input: {
  /** The running turn's tail is the activity line: nothing (a prompt the reader owes) replaces it. */
  draws: boolean
  thinking: boolean
  stopping?: boolean
  activityText?: string | null
  messages: readonly NativeChatMessage[]
  inLiveWorkingTurn: (index: number) => boolean
}): NativeChatLiveLine | null {
  if (!input.draws) {
    return null
  }
  const stopping = input.stopping === true
  const activeTool =
    stopping || input.thinking
      ? null
      : selectNativeChatLiveTool(input.messages, input.inLiveWorkingTurn)
  return {
    thinking: input.thinking,
    stopping,
    activityText: input.activityText ?? null,
    activeTool,
    // Rows never say "Thinking", so the line discloses only while it is the one that does.
    reasoning:
      input.thinking && !stopping
        ? selectNativeChatLiveReasoning(input.messages, input.inLiveWorkingTurn)
        : null
  }
}

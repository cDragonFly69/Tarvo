import { isNativeChatCompactionBoundary } from '../../native-chat-context-usage'
import { isNativeChatTavroCard } from '../../native-chat-tavro-card'
import type { NativeChatMessage } from '../../native-chat-types'
import { nativeChatRowRendersContent } from '../row-content/native-chat-row-content'
import type { NativeChatTurnStatus } from './native-chat-turn-status'

const COMPACT_SLASH_COMMAND = /^\/compact(?:\s|$)/i

/** User-sent `/compact` command rows (both structured and transcript-replayed) stay hidden. */
export function isNativeChatCompactCommandMessage(message: NativeChatMessage): boolean {
  if (
    message.role !== 'user' ||
    message.unsent === true ||
    message.from !== undefined ||
    message.automationRun !== undefined ||
    message.stoppedBeforeStart === true ||
    isNativeChatTavroCard(message)
  ) {
    return false
  }
  if (message.command) {
    return message.command.name === 'compact'
  }
  if (message.blocks.length === 0) {
    return false
  }
  const texts: string[] = []
  for (const block of message.blocks) {
    if (block.type !== 'text') {
      return false
    }
    texts.push(block.text)
  }
  return COMPACT_SLASH_COMMAND.test(texts.join('\n').trim())
}

/** Keep the opener for turn ownership and retries, even when only its divider draws. */
export function nativeChatSilentCompactTurnKeys(input: {
  messages: readonly NativeChatMessage[]
  turnKeys: readonly (string | undefined)[]
  completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
  liveTurnKey?: string
  isWorking?: boolean
  receipts?: ReadonlyMap<string, unknown>
  keepsTurn?: (key: string) => boolean
}): ReadonlySet<string> {
  const { messages, turnKeys, completedByTurn, liveTurnKey, isWorking, receipts } = input
  const silent = new Set<string>()
  messages.forEach((message, index) => {
    const key = turnKeys[index]
    if (
      key === undefined ||
      (!isNativeChatCompactCommandMessage(message) && !isNativeChatCompactionBoundary(message))
    ) {
      return
    }
    const status = completedByTurn[key]
    const settled =
      status?.workedSeconds != null &&
      (status.verdict === undefined || status.verdict === 'success')
    if ((settled || (isWorking && key === liveTurnKey && !status)) && !input.keepsTurn?.(key)) {
      silent.add(key)
    }
  })
  if (silent.size === 0) {
    return silent
  }
  messages.forEach((message, index) => {
    const key = turnKeys[index]
    if (key === undefined || !silent.has(key)) {
      return
    }
    if (
      receipts?.has(message.id) ||
      isNativeChatTavroCard(message) ||
      message.blocks.some(
        (block) => block.type === 'text' && (block.tone === 'error' || block.failure !== undefined)
      ) ||
      ((message.role === 'assistant' || message.role === 'tool' || message.role === 'reasoning') &&
        nativeChatRowRendersContent(message.blocks))
    ) {
      silent.delete(key)
    }
  })
  return silent
}

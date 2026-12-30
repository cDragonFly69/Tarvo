import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../shared/native-chat/native-chat-types'
import { deriveNativeChatRowContent } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-row-content'
import { nativeChatTurnFoldRow } from '../../../../../../shared/native-chat/transcript/folding/native-chat-turn-fold'
import type { NativeChatTurnStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

/** The person, a newer message or a failure ended it; a crash or quit has its own notice. */
export function nativeChatTurnCutShort(status: NativeChatTurnStatus | undefined): boolean {
  return (
    status?.verdict === 'cancellation' ||
    status?.verdict === 'superseded' ||
    status?.verdict === 'failure'
  )
}

/** Every tool block of each folding turn, for the one line that stands in for its steps. */
export function nativeChatTurnSteps(
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[],
  foldableTurnKeys: ReadonlySet<string>
): ReadonlyMap<string, readonly NativeChatBlock[]> {
  const steps = new Map<string, NativeChatBlock[]>()
  if (foldableTurnKeys.size === 0) {
    return steps
  }
  for (const [index, message] of messages.entries()) {
    const turnKey = turnKeys[index]
    if (turnKey === undefined || !foldableTurnKeys.has(turnKey)) {
      continue
    }
    const { tools } = deriveNativeChatRowContent(message.blocks)
    if (tools.length > 0) {
      const turn = steps.get(turnKey)
      if (turn) {
        turn.push(...tools)
      } else {
        steps.set(turnKey, [...tools])
      }
    }
  }
  return steps
}

/** Turns whose failure already has a row naming the cause and what to do about it. */
export function nativeChatTurnsWithFailureRow(
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[]
): ReadonlySet<string> {
  const turns = new Set<string>()
  for (const [index, message] of messages.entries()) {
    const turnKey = turnKeys[index]
    if (
      turnKey !== undefined &&
      message.role === 'system' &&
      nativeChatTurnFoldRow(message, turnKey, undefined).reportsFailure
    ) {
      turns.add(turnKey)
    }
  }
  return turns
}

import type { NativeChatAwaitingInput } from '../../../../../../shared/native-chat/transcript/turns/native-chat-terminal-turn'

export function transcriptTailRow(
  isWorking: boolean,
  awaitingInput: NativeChatAwaitingInput | null
): 'awaiting-input' | 'awaiting-card' | 'activity' | null {
  if (awaitingInput === 'unshown') {
    return 'awaiting-input'
  }
  if (awaitingInput !== null) {
    return 'awaiting-card'
  }
  return isWorking ? 'activity' : null
}

import {
  AGENT_SESSION_RESTART_CONTINUATION_MESSAGE,
  AGENT_SESSION_RESTART_WORK_CONTINUATION_MESSAGE
} from '../../../agent-session/lifecycle/stopping/agent-session-restart-continuation'
import type { NativeChatMessage } from '../../native-chat-types'
import { NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE } from './native-chat-paused-turn'
import { NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE } from './native-chat-usage-limit-cut'

const AUTO_CONTINUE_PROMPT_TEXTS: ReadonlySet<string> = new Set([
  NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE,
  NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE,
  AGENT_SESSION_RESTART_CONTINUATION_MESSAGE,
  AGENT_SESSION_RESTART_WORK_CONTINUATION_MESSAGE
])

/** System-generated user prompts sent to resume paused, quota-cut, or restarted turns. */
export function isNativeChatAutoContinueMessage(
  message: Pick<NativeChatMessage, 'role' | 'blocks'>
): boolean {
  if (message.role !== 'user' || message.blocks.length === 0) {
    return false
  }
  const texts: string[] = []
  for (const block of message.blocks) {
    if (block.type !== 'text') {
      return false
    }
    texts.push(block.text)
  }
  return AUTO_CONTINUE_PROMPT_TEXTS.has(texts.join('\n').trim())
}

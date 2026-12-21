import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatStructuredComposerTransport } from '../../composer/submit/native-chat-structured-composer-transport'

/** The latest prompt the person sent, which a failed response can retry. */
export function lastRetryableUserPrompt(messages: readonly NativeChatMessage[]): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (
      !message ||
      message.role !== 'user' ||
      message.from ||
      message.tavroNotice ||
      message.automationRun ||
      message.agentStart ||
      message.command ||
      message.queued
    ) {
      continue
    }
    const text = message.blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim()
    if (text) {
      return message.translationOriginal?.trim() || text
    }
  }
  return null
}

export function retryLastUserPrompt(
  messages: readonly NativeChatMessage[],
  transport: Pick<NativeChatStructuredComposerTransport, 'send' | 'onSubmitted'>
): void {
  const prompt = lastRetryableUserPrompt(messages)
  if (!prompt) {
    return
  }
  const outcome = transport.send(prompt, [])
  if (outcome !== false) {
    transport.onSubmitted?.()
  }
}

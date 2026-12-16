import type { Translate } from '@/i18n/use-translate'
import { useNativeChatAgent } from '../../native-chat-agent-context'
import { agentRuntimeId } from '../../../../../../shared/native-chat/agent-runtime'

export type NativeChatThinkingStyle = 'gemini' | 'claude' | 'gpt' | 'grok' | 'deepseek' | 'default'
type ThinkingSource = { agent?: string; model?: string; provider?: string }

export function resolveNativeChatThinkingStyle({ agent }: ThinkingSource): NativeChatThinkingStyle {
  switch (agentRuntimeId(agent)) {
    case 'codex':
      return 'gpt'
    case 'claude-code':
      return 'claude'
    case 'gemini-cli':
    case 'antigravity':
      return 'gemini'
    case 'deepseek-harness':
      return 'deepseek'
    case 'grok-build':
      return 'grok'
    default:
      return 'default'
  }
}

export function useNativeChatThinkingStyle(): NativeChatThinkingStyle {
  return resolveNativeChatThinkingStyle({ agent: useNativeChatAgent() })
}

export function nativeChatThinkingLabel(
  style: NativeChatThinkingStyle,
  live: boolean,
  t: Translate,
  duration?: string
): string | undefined {
  switch (style) {
    case 'claude':
      if (duration) {
        return t('components.native-chat.thoughtForDuration', 'Thought for {{duration}}', {
          duration
        })
      }
      return live
        ? t('components.native-chat.status.thinking', 'Thinking')
        : t('components.native-chat.thought', 'Thought')
    case 'gpt':
      if (duration) {
        return t('components.native-chat.status.workedFor', 'Worked for {{value0}}', {
          value0: duration
        })
      }
      return live
        ? t('components.native-chat.status.timelineWorking', 'Working')
        : t('components.native-chat.status.worked', 'Worked')
    case 'deepseek':
      if (duration) {
        return t('components.native-chat.status.reasonedFor', 'Reasoned for {{duration}}', {
          duration
        })
      }
      return live
        ? t('components.native-chat.status.reasoning', 'Reasoning')
        : t('components.native-chat.status.reasoned', 'Reasoned')
    case 'gemini':
    case 'grok':
    case 'default':
      return undefined
  }
}

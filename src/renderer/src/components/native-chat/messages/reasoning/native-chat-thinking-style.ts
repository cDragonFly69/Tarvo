import { useNativeChatAgent } from '../../native-chat-agent-context'
import { agentRuntimeId } from '../../../../../../shared/native-chat/agent-runtime'

export type NativeChatThinkingStyle = 'gemini' | 'claude' | 'gpt' | 'grok' | 'deepseek' | 'default'
type ThinkingSource = { agent?: string; model?: string; provider?: string }

export function hasPhasedThinkingIcon(style: NativeChatThinkingStyle): boolean {
  return style === 'claude' || style === 'gpt'
}

export function resolveNativeChatThinkingStyle({ agent }: ThinkingSource): NativeChatThinkingStyle {
  switch (agentRuntimeId(agent)) {
    case 'codex':
      return 'gpt'
    case 'claude-code':
      return 'claude'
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

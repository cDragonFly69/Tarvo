import { createContext, useContext, useMemo } from 'react'
import type { Translate } from '@/i18n/use-translate'
import { useNativeChatAgent } from '../../native-chat-agent-context'
import {
  agentModelBrand,
  nativeChatModelBrand
} from '../../session/options/controls/native-chat-model-brand'

export type NativeChatThinkingStyle = 'gemini' | 'claude' | 'gpt' | 'grok' | 'deepseek' | 'default'
type ThinkingSource = { agent?: string; model?: string; provider?: string }

export function resolveNativeChatThinkingStyle(
  { agent, model, provider }: ThinkingSource,
  inherited?: NativeChatThinkingStyle
): NativeChatThinkingStyle {
  const client = agentModelBrand(agent)
  const source = agentModelBrand(provider)
  // Antigravity can run other models while retaining its own presentation.
  if (client === 'google' || source === 'google') {
    return 'gemini'
  }
  const family = nativeChatModelBrand(model?.trim())
  if (inherited && family === 'other' && (source === 'other' || source === client)) {
    return inherited
  }
  const brand = family !== 'other' ? family : source !== 'other' ? source : client
  switch (brand) {
    case 'google':
      return 'gemini'
    case 'anthropic':
      return 'claude'
    case 'openai':
      return 'gpt'
    case 'deepseek':
      return 'deepseek'
    case 'xai':
      return 'grok'
    case 'zhipu':
    case 'qwen':
    case 'kimi':
    case 'minimax':
    case 'mistral':
    case 'other':
      return 'default'
  }
}

export const NativeChatThinkingStyleContext = createContext<NativeChatThinkingStyle | undefined>(
  undefined
)

export function useNativeChatThinkingStyle(
  message?: Pick<ThinkingSource, 'model' | 'provider'>
): NativeChatThinkingStyle {
  const agent = useNativeChatAgent()
  const inherited = useContext(NativeChatThinkingStyleContext)
  const model = message?.model
  const provider = message?.provider
  return useMemo(
    () =>
      inherited && !model && !provider
        ? inherited
        : resolveNativeChatThinkingStyle({ agent, model, provider }, inherited),
    [agent, inherited, model, provider]
  )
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

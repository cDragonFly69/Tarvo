import { useContext } from 'react'
import { RefreshCw, Sparkles } from 'lucide-react'
import { GrokBuildDotGrid } from '../../../grok/GrokBuildDotGrid'
import { AgentCompactingGlyph } from '../AgentCompactingGlyph'
import { DeepSeekPetals } from '../DeepSeekPetals'
import type { NativeChatActivityOrbLook } from '../native-chat-activity-phase'
import { hasPhasedThinkingIcon, useNativeChatThinkingStyle } from '../native-chat-thinking-style'
import { ThinkingIcon, ThinkingVisibleContext } from '../NativeChatThinkingGlyph'

/** Each agent's own live figure. Codex and Claude change theirs with the work; the rest keep one. */
export function NativeChatLiveGlyph({
  look
}: {
  look: NativeChatActivityOrbLook
}): React.JSX.Element {
  const style = useNativeChatThinkingStyle()
  const visible = useContext(ThinkingVisibleContext)
  if (hasPhasedThinkingIcon(style)) {
    return (
      <ThinkingIcon
        agentStyle={style}
        phase={look.phase}
        variant={look.variant}
        action={look.action}
      />
    )
  }
  if (look.phase === 'retrying') {
    return (
      <RefreshCw
        aria-hidden
        className="size-3.5 animate-spin text-chat-foreground-faint motion-reduce:animate-none"
      />
    )
  }
  if (look.phase === 'compacting' && style !== 'gpt') {
    return <AgentCompactingGlyph agentStyle={style} visible={visible} />
  }
  switch (style) {
    case 'gemini':
      return (
        <Sparkles
          aria-hidden
          className="native-chat-thinking-pulse size-3.5 text-[var(--ag-accent)] motion-reduce:animate-none"
        />
      )
    case 'deepseek':
      return <DeepSeekPetals />
    case 'grok':
      return <GrokBuildDotGrid />
    default:
      return <ThinkingIcon agentStyle={style} />
  }
}

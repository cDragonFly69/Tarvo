import { ThinkingIcon, ThinkingVisibleContext } from './NativeChatThinkingGlyph'
import { DeepSeekActivity } from './DeepSeekActivity'
import type {
  NativeChatActivityActionHint,
  NativeChatActivityPhase
} from './native-chat-activity-phase'
import type { ThinkingOrbVariant } from './thinking-orbs-engine'
import { useNativeChatThinkingStyle } from './native-chat-thinking-style'
import { useContext } from 'react'
import { ChevronRight } from 'lucide-react'
import { ActivityShimmerOverlay } from '../../tools/runs/WorkLog'
export { ThinkingVisibleContext }
export function NativeChatThinkingMotion({
  label,
  phase = 'reasoning',
  variant,
  actionHint,
  chevron = false
}: {
  label: string
  phase?: NativeChatActivityPhase
  variant?: ThinkingOrbVariant
  actionHint?: NativeChatActivityActionHint
  chevron?: boolean
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  const style = useNativeChatThinkingStyle()
  if (style === 'deepseek') {
    return <DeepSeekActivity live activity={label} compacting={phase === 'compacting'} />
  }
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-chat-foreground-faint">
      <ThinkingIcon agentStyle={style} phase={phase} variant={variant} actionHint={actionHint} />
      <span className="relative truncate">
        {label}
        {visible && <ActivityShimmerOverlay>{label}</ActivityShimmerOverlay>}
      </span>
      {chevron && <ChevronRight aria-hidden className="size-3.5" />}
    </span>
  )
}

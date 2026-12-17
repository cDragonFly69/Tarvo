import { ThinkingIcon } from './NativeChatThinkingGlyph'
import { createContext, useContext } from 'react'
import { ChevronRight } from 'lucide-react'
import { ActivityShimmerOverlay } from '../../tools/runs/WorkLog'
export const ThinkingVisibleContext = createContext(true)
export function NativeChatThinkingMotion({
  label,
  chevron = false
}: {
  label: string
  chevron?: boolean
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-chat-foreground-faint">
      <ThinkingIcon />
      <span className="relative truncate">
        {label}
        {visible && <ActivityShimmerOverlay>{label}</ActivityShimmerOverlay>}
      </span>
      {chevron && <ChevronRight aria-hidden className="size-3.5" />}
    </span>
  )
}

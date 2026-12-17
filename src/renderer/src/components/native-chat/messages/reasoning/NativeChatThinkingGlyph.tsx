import { Sparkles } from 'lucide-react'

import { NativeChatSparkleGlyph } from './NativeChatSparkleGlyph'
import type { NativeChatThinkingStyle } from './native-chat-thinking-style'

export function NativeChatThinkingGlyph({
  style,
  sparkleClassName
}: {
  style: NativeChatThinkingStyle
  live?: boolean
  sparkleClassName: string
}): React.JSX.Element {
  if (style === 'gemini') {
    return <NativeChatSparkleGlyph className={sparkleClassName} />
  }
  return <ThinkingIcon />
}

export function ThinkingIcon(): React.JSX.Element {
  return <Sparkles aria-hidden strokeWidth={1.7} className="size-4.5 shrink-0" />
}

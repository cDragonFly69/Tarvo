import { Brain } from 'lucide-react'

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
  return <Brain aria-hidden className={sparkleClassName} />
}

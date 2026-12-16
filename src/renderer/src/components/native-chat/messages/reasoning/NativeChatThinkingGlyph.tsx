import { CircleDashed } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { NativeChatSparkleGlyph } from './NativeChatSparkleGlyph'
import type { NativeChatThinkingStyle } from './native-chat-thinking-style'

export function NativeChatThinkingGlyph({
  style,
  live = false,
  sparkleClassName
}: {
  style: NativeChatThinkingStyle
  live?: boolean
  sparkleClassName: string
}): React.JSX.Element {
  if (style === 'gemini') {
    return <NativeChatSparkleGlyph className={sparkleClassName} />
  }
  const className = cn(
    'size-3.5 shrink-0 text-[var(--chat-timeline-accent)]',
    live && (style === 'gpt' ? 'native-chat-tool-run-sparkle' : 'native-chat-thinking-pulse')
  )
  if (style === 'default' || style === 'grok') {
    return <CircleDashed aria-hidden className={className} />
  }
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      className={className}
    >
      {style === 'claude' ? (
        <path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4" />
      ) : style === 'gpt' ? (
        <>
          <circle cx="8" cy="8" r="5.5" strokeDasharray="9 4" strokeLinecap="butt" />
          <circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" />
        </>
      ) : (
        <>
          <path d="M2.5 9.5c1.5-3.2 4-4.8 6.8-4.5 2 .2 3.5 1.4 4.2 3.2-1.8 2.4-4.5 3.4-7.4 2.8-1.5-.3-2.7-.8-3.6-1.5Z" />
          <circle cx="10.2" cy="7.6" r=".9" fill="currentColor" stroke="none" />
        </>
      )}
    </svg>
  )
}

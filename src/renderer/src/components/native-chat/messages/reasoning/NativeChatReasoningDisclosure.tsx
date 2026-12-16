import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { NativeChatCodeBlock } from '../../markdown/code/NativeChatCodeBlock'
import { NativeChatMarkdown } from '../../markdown/NativeChatMarkdown'
import { NativeChatPacedMarkdown } from '../../markdown/NativeChatPacedMarkdown'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import { useInWorkLogList } from '../../tools/runs/WorkLog'
import { useNativeChatThinkingStyle } from './native-chat-thinking-style'

/** Bound reasoning height so expanded streaming output cannot grow the transcript indefinitely. */
export function NativeChatReasoningBody({
  markdown,
  rowKey,
  streaming = false,
  savedRevision
}: {
  markdown: string
  /** The reasoning block's disclosure key, shared by its live line and finished row. */
  rowKey?: string
  /** The block is still arriving under the live activity line. */
  streaming?: boolean
  /** The reasoning row's saved journal revision, while it streams. */
  savedRevision?: number
}): React.JSX.Element {
  const isAntigravity = useIsAntigravityNativeChat()
  const inWorkLog = useInWorkLogList()
  const thinkingStyle = useNativeChatThinkingStyle()
  const isGemini = isAntigravity || thinkingStyle === 'gemini'
  const markdownProps = {
    variant: 'document' as const,
    className: 'text-sm',
    renderCodeBlock: NativeChatCodeBlock,
    linkifyFilePaths: true
  }
  return (
    <div
      data-native-chat-message-tone="faint"
      data-antigravity-thought-body={isGemini ? 'true' : undefined}
      className={cn(
        'ml-1.5 mt-1.5 pl-3.5 text-chat-foreground-faint',
        !inWorkLog && 'scrollbar-sleek max-h-80 overflow-y-auto',
        isGemini ? 'border-l-2 border-[var(--ag-thought-border)]' : 'text-sm leading-relaxed'
      )}
    >
      {/* Reasoning steps on the reveal clock, so a slow-to-draw block backs off as replies do; it
          stays mounted as it ends, keeping a reader's selection. */}
      {rowKey !== undefined ? (
        <NativeChatPacedMarkdown
          {...markdownProps}
          rowKey={rowKey}
          content={markdown}
          streaming={streaming}
          savedRevision={savedRevision}
        />
      ) : (
        <NativeChatMarkdown {...markdownProps} content={markdown} streaming={streaming} />
      )}
    </div>
  )
}

export function NativeChatReasoningChevron(): React.JSX.Element {
  return (
    <ChevronRight
      aria-hidden
      className="size-3.5 shrink-0 text-chat-foreground-faint opacity-70 transition-all group-hover/reasoning:text-chat-foreground group-hover/reasoning:opacity-100 group-data-[state=open]/reasoning:rotate-90 group-data-[state=open]/reasoning:opacity-100 motion-reduce:transition-none"
    />
  )
}

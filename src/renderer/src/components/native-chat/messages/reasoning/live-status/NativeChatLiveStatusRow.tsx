import { useContext, type ReactNode } from 'react'
import { cn } from '@/lib/class-names'
import { ActivityShimmerOverlay } from '../../../tools/runs/WorkLog'
import { ThinkingVisibleContext } from '../NativeChatThinkingGlyph'

/** The one line under a running turn: figure, words, clock, and what it is working on below. */
export function NativeChatLiveStatusRow({
  glyph,
  label,
  aside,
  detail,
  code = false,
  tone = 'normal',
  trailing,
  children
}: {
  glyph: ReactNode
  label: string
  aside?: ReactNode
  detail?: string
  code?: boolean
  tone?: 'normal' | 'attention'
  trailing?: ReactNode
  children?: ReactNode
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  return (
    <div className="flex min-w-0 items-start gap-2 text-chat-summary">
      <span className="flex h-6 w-5 shrink-0 items-center justify-center">{glyph}</span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 min-w-0 items-center gap-1.5">
          {/* Only the words are announced; a ticking clock would speak every second. */}
          <span
            aria-live="polite"
            className={cn(
              'relative min-w-0 truncate',
              tone === 'attention' ? 'text-status-warning-text' : 'text-chat-foreground-faint'
            )}
          >
            {label}
            {tone === 'normal' && visible ? (
              <ActivityShimmerOverlay>{label}</ActivityShimmerOverlay>
            ) : null}
          </span>
          {aside ? (
            <span className="shrink-0 whitespace-nowrap text-chat-time tabular-nums">
              · {aside}
            </span>
          ) : null}
          {trailing}
        </div>
        {detail ? (
          <div
            className={cn(
              'truncate text-chat-foreground-faint',
              code ? 'font-mono text-chat-code' : 'text-chat-preview'
            )}
            title={detail}
            data-native-chat-live-detail=""
          >
            {detail}
          </div>
        ) : null}
        {children}
      </div>
    </div>
  )
}

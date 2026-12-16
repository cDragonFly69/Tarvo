import { CircleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { NATIVE_CHAT_TOOL_ACTIVITY_COPY } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'

/** Count failures separately from calls interrupted by Stop. */
export function NativeChatToolRunCallCounts({
  failed,
  interrupted,
  classic = false
}: {
  failed: number
  interrupted: number
  classic?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const marks = [
    failed > 0
      ? {
          kind: 'failed' as const,
          text: t(
            'components.native-chat.tool.failedCount',
            NATIVE_CHAT_TOOL_ACTIVITY_COPY.failedCount,
            { value0: failed }
          ),
          label: t(
            'components.native-chat.tool.failedCallsLabel',
            NATIVE_CHAT_TOOL_ACTIVITY_COPY.failedCallsLabel,
            { value0: failed }
          )
        }
      : null,
    interrupted > 0
      ? {
          kind: 'interrupted' as const,
          text: t(
            'components.native-chat.tool.interruptedCount',
            NATIVE_CHAT_TOOL_ACTIVITY_COPY.interruptedCount,
            { value0: interrupted }
          ),
          label: t(
            'components.native-chat.tool.interruptedCallsLabel',
            NATIVE_CHAT_TOOL_ACTIVITY_COPY.interruptedCallsLabel,
            { value0: interrupted }
          )
        }
      : null
  ].filter((mark) => mark !== null)
  if (marks.length === 0) {
    return null
  }
  if (classic) {
    return (
      /* Keep counts outside truncation and on the first summary line so narrow panes cannot hide outcomes. */
      <span className="flex h-[1lh] shrink-0 items-center" data-native-chat-tool-run-failures="">
        <span
          aria-label={marks.map((mark) => mark.label).join(', ')}
          className="shrink-0 font-sans text-xs tabular-nums text-chat-foreground-faint transition-colors group-hover/tool-run:text-chat-foreground"
        >
          <span aria-hidden> · </span>
          {marks.map((mark) => mark.text).join(', ')}
        </span>
      </span>
    )
  }
  return (
    /* Keep counts outside truncation and on the summary line so narrow panes cannot hide outcomes. */
    <span className="inline-flex shrink-0 items-center gap-1" data-native-chat-tool-run-failures="">
      {marks.map((mark) => (
        <span
          key={mark.kind}
          role="img"
          aria-label={mark.label}
          title={mark.label}
          className={
            mark.kind === 'failed'
              ? 'inline-flex shrink-0 items-center gap-1 rounded-full bg-destructive/10 px-1.5 py-0.5 text-xs font-medium tabular-nums text-destructive'
              : 'inline-flex shrink-0 items-center rounded-full bg-chat-code-surface px-1.5 py-0.5 text-xs font-medium tabular-nums text-chat-foreground-faint'
          }
        >
          {mark.kind === 'failed' ? (
            <CircleAlert aria-hidden className="size-2.5 shrink-0" />
          ) : null}
          <span aria-hidden>{mark.text}</span>
        </span>
      ))}
    </span>
  )
}

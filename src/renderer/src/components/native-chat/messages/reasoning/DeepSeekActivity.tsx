import { Atom, ChevronDown } from 'lucide-react'
import { useContext, type ReactNode } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { ActivityShimmerOverlay } from '../../tools/runs/WorkLog'
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { useNativeChatElapsedSeconds } from '../../conversation/turns/use-native-chat-elapsed-seconds'
import { AgentCompactingGlyph } from './AgentCompactingGlyph'
import { ThinkingVisibleContext } from './NativeChatThinkingGlyph'

// Adapted from Tianshu-harness src/tui/activity-status.ts (Apache-2.0):
// use the host's end timestamp for history and Tavro's shared clock only while live.
export function DeepSeekActivity({
  live,
  seconds,
  activity,
  compacting = false
}: {
  live: boolean
  seconds?: number | null
  activity?: string
  compacting?: boolean
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const visible = useContext(ThinkingVisibleContext)
  const time = seconds == null ? '' : formatNativeChatDuration(seconds)
  const duration = locale.startsWith('zh')
    ? time
        .replace('h', locale.includes('Hant') || locale.includes('TW') ? ' 小時' : ' 小时')
        .replace('m', ' 分')
        .replace('s', ' 秒')
    : time
  if (!live) {
    return duration
      ? t('components.native-chat.deepSeek.completedFor', 'Completed in {{duration}}', { duration })
      : t('components.native-chat.deepSeek.completed', 'Completed')
  }
  const title = activity ?? t('components.native-chat.deepSeek.thinking', 'Thinking deeply')
  const label = duration
    ? t('components.native-chat.deepSeek.elapsed', '{{title}}, {{duration}} elapsed', {
        title,
        duration
      })
    : title
  return (
    <span
      data-deepseek-activity=""
      className="inline-flex max-w-full items-center gap-1.5 align-bottom font-medium text-chat-thinking-deepseek tabular-nums"
    >
      {compacting ? (
        <AgentCompactingGlyph agentStyle="deepseek" visible={visible} />
      ) : (
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinejoin="round"
          className="size-4.5 shrink-0 motion-safe:animate-[spin_2.5s_linear_infinite]"
        >
          {[0, 120, 240].map((angle) => (
            <path
              key={angle}
              transform={`rotate(${angle} 12 12)`}
              d="M12 12C9 11 4 11 3 3C9 4 12 6 12 12Z"
            />
          ))}
        </svg>
      )}
      <span className="relative truncate">
        {label}
        <ActivityShimmerOverlay className="text-chat-foreground-faint">
          {label}
        </ActivityShimmerOverlay>
      </span>
      <span aria-hidden className="motion-safe:animate-pulse">
        …
      </span>
    </span>
  )
}

export function DeepSeekReasoningStatus({
  startedAt,
  completedAt,
  live
}: {
  startedAt: number | null
  completedAt?: number
  live: boolean
}) {
  const elapsed = useNativeChatElapsedSeconds(startedAt, live)
  const recorded =
    completedAt != null && startedAt != null && completedAt >= startedAt
      ? (completedAt - startedAt) / 1000
      : null
  return <DeepSeekActivity live={live} seconds={live ? elapsed : recorded} />
}

export function DeepSeekAnalysis({
  children,
  thought
}: {
  children: ReactNode
  thought?: boolean
}) {
  const t = useTranslate()
  return (
    <details
      open
      className="group/analysis mt-2 border-t border-border pt-2 text-chat-preview text-chat-foreground-faint"
    >
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-1.5 hover:text-chat-foreground">
        <ChevronDown aria-hidden className="size-3.5 group-open/analysis:rotate-180" />
        {t('components.native-chat.deepSeek.analysis', 'Analysis complete')}
      </summary>
      {thought ? (
        <div className="flex min-w-0 items-start gap-1.5">
          <Atom aria-hidden className="mt-1 size-4 shrink-0" />
          <span className="shrink-0 leading-relaxed">
            {t('components.native-chat.thought', 'Thought')} ·
          </span>
          <div className="min-w-0 flex-1 [&>div]:m-0 [&>div]:p-0">{children}</div>
        </div>
      ) : (
        children
      )}
    </details>
  )
}

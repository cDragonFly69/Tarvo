import { Check, ChevronRight, CircleAlert, CircleMinus, Dot } from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const claudeCodeInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

export function renderClaudeCodeProgress(
  title: string,
  summary: string,
  live: boolean
): React.JSX.Element {
  return live ? (
    <NativeChatThinkingMotion label={title} style="claude" />
  ) : (
    <span className="truncate">{summary}</span>
  )
}

export function renderClaudeCodeCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="shrink-0 text-xs tabular-nums text-chat-foreground-faint">{duration}</span>
  )
}

export function renderClaudeCodeError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed' || !row.errorPreview) {
    return null
  }
  return (
    <span
      className="truncate text-xs text-destructive"
      title={row.errorPreview}
      data-claude-error-preview=""
    >
      {row.errorPreview}
    </span>
  )
}

export function renderClaudeCodeToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const Mark =
    row.state === 'failed'
      ? CircleAlert
      : row.state === 'completed'
        ? Check
        : row.state === 'interrupted'
          ? CircleMinus
          : Dot
  const label = describeLatestToolCall(row.call) ?? row.call.name
  return (
    <span
      key={row.id || index}
      className="flex w-full min-w-0 items-center gap-1.5 text-xs"
      data-claude-tool-kind={row.kind}
      data-claude-tool-state={row.state}
    >
      <Mark
        aria-hidden
        className={cn(
          'size-3.5 shrink-0',
          row.state === 'failed' && 'text-destructive',
          row.state === 'running' && 'animate-pulse text-chat-foreground'
        )}
      />
      <span className={cn('truncate', row.kind === 'agent' ? 'font-medium' : 'font-mono')}>
        {label}
      </span>
      {row.state === 'failed' && row.errorPreview ? (
        <span className="truncate text-destructive/90" title={row.errorPreview}>
          — {row.errorPreview}
        </span>
      ) : null}
    </span>
  )
}

export function renderClaudeCodeHistorySummary(rows: readonly Activity[], summary: string): string {
  const focus =
    rows.find((row) => row.state === 'failed') ??
    rows.find((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

export function ClaudeCodeTimeline({
  rows,
  hiddenRunningCount,
  live,
  open,
  toggle,
  title,
  summary,
  duration,
  failed,
  interrupted,
  children
}: TimelineProps): React.JSX.Element {
  const focus =
    rows.find((row) => row.state === 'failed') ??
    rows.find((row) => row.state === 'running') ??
    rows.at(-1)
  const preview = open || live ? rows : focus ? [focus] : []

  return (
    <div className="space-y-1" data-native-timeline="claude-code">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="group flex w-full flex-col gap-0.5 rounded-lg px-1 py-1 text-left text-sm hover:bg-accent/20"
      >
        <span className="flex w-full items-center gap-2">
          {renderClaudeCodeProgress(title, summary, live)}
          <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
          {renderClaudeCodeCompletion(duration)}
          <ChevronRight
            aria-hidden
            className={cn('ml-auto size-3.5 shrink-0', open && 'rotate-90')}
          />
        </span>
        {preview.map((row, index) => renderClaudeCodeToolRow(row, index))}
        {live && hiddenRunningCount > 0 ? (
          <span
            className="pl-5 text-xs text-chat-foreground-faint"
            data-claude-parallel-overflow={hiddenRunningCount}
          >
            +{hiddenRunningCount} running
          </span>
        ) : null}
      </button>
      {children}
    </div>
  )
}

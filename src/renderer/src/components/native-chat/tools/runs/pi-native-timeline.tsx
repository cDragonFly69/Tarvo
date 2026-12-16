import { Check, ChevronRight, CircleAlert, CircleMinus, Dot } from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { classifyPiTool } from '../../../../../../shared/native-chat/tools/pi-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const piInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

export function renderPiProgress(title: string, summary: string, live: boolean): React.JSX.Element {
  return live ? (
    <NativeChatThinkingMotion label={title} style="default" />
  ) : (
    <span className="truncate font-mono text-xs font-medium">{summary}</span>
  )
}

export function renderPiCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-chat-foreground-faint">
      {duration}
    </span>
  )
}

export function renderPiError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-destructive"
      data-pi-error=""
    >
      {row.exitCode !== undefined ? `exit ${row.exitCode}` : 'error'}
    </span>
  )
}

export function renderPiToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const toolKind = classifyPiTool(row)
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
    <li
      key={row.id || index}
      className="flex min-w-0 items-center gap-1.5 font-mono text-xs"
      data-pi-tool={toolKind}
      data-pi-state={row.state}
    >
      <Mark
        aria-hidden
        className={cn(
          'size-3 shrink-0',
          row.state === 'failed' && 'text-destructive',
          row.state === 'running' && 'animate-pulse text-chat-foreground'
        )}
      />
      <span className="shrink-0 text-chat-foreground-faint">{toolKind}</span>
      <span className="min-w-0 truncate text-chat-foreground">{label}</span>
      {row.exitCode !== undefined && row.state === 'failed' ? (
        <span className="shrink-0 text-destructive">[{row.exitCode}]</span>
      ) : null}
      {row.state === 'failed' && row.errorPreview ? (
        <span className="min-w-0 truncate text-destructive/90" title={row.errorPreview}>
          — {row.errorPreview}
        </span>
      ) : null}
    </li>
  )
}

export function renderPiHistorySummary(rows: readonly Activity[], summary: string): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

export function PiTimelineRenderer({
  rows,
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
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'running') ??
    rows.at(-1)
  const detail = live
    ? ((focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary)
    : renderPiHistorySummary(rows, summary)

  const stepItems = rows
    .map((row, index) => renderPiToolRow(row, index))
    .filter((entry): entry is React.JSX.Element => entry !== null)

  return (
    <div className="space-y-1" data-native-timeline="pi">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left text-sm hover:bg-accent/20"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {renderPiProgress(title, summary, live)}
        <span
          className="min-w-0 truncate font-mono text-xs text-chat-foreground-faint"
          title={detail}
        >
          {detail}
        </span>
        {renderPiError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {renderPiCompletion(duration)}
      </button>
      {open && stepItems.length > 0 ? (
        <ul className="space-y-0.5 pl-4" data-pi-steps={stepItems.length}>
          {stepItems}
        </ul>
      ) : null}
      {children}
    </div>
  )
}

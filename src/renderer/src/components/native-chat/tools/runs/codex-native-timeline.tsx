import { useTranslate } from '@/i18n/use-translate'
import { ChevronRight, CircleAlert } from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const codexInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: false,
  preserveUserDisclosure: true
}

export function renderCodexProgress(title: string, live: boolean): React.JSX.Element {
  return (
    <span className="shrink-0">
      {live ? <NativeChatThinkingMotion label={title} style="gpt" /> : title}
    </span>
  )
}

export function renderCodexCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return <span className="ml-auto shrink-0 text-xs tabular-nums">{duration}</span>
}

export function renderCodexError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  if (row.exitCode !== undefined) {
    return (
      <code className="shrink-0 text-xs text-destructive" data-codex-exit-code={row.exitCode}>
        exit {row.exitCode}
      </code>
    )
  }
  return <CircleAlert aria-hidden className="size-3.5 shrink-0 text-destructive" />
}

export function renderCodexToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (row.kind === 'exploration' && row.count > 1) {
    const samples = (row.foldedCalls ?? (row.call ? [row.call] : []))
      .slice(0, 3)
      .map((call) => describeLatestToolCall(call))
      .filter((label): label is string => Boolean(label))
    return (
      <li key={row.id || index} className="truncate" data-codex-exploration-group={row.count}>
        <span>{`${row.count} steps`}</span>
        {samples.length > 0 ? (
          <span className="ml-1.5 text-chat-foreground-faint/80">· {samples.join(', ')}</span>
        ) : null}
      </li>
    )
  }
  if (row.state === 'failed' && row.errorPreview) {
    return (
      <li key={row.id || index} className="truncate text-destructive" data-codex-error-row="">
        {row.call ? `${describeLatestToolCall(row.call) ?? row.call.name}: ` : ''}
        {row.errorPreview}
      </li>
    )
  }
  return null
}

export function renderCodexHistorySummary(rows: readonly Activity[], summary: string): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (
    (focus?.call && focus.count === 1 ? describeLatestToolCall(focus.call) : undefined) ?? summary
  )
}

export function CodexTimeline({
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
  const t = useTranslate()

  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'running') ??
    rows.at(-1)
  const detail = live
    ? ((focus?.call && focus.count === 1 ? describeLatestToolCall(focus.call) : undefined) ??
      summary)
    : renderCodexHistorySummary(rows, summary)

  const explorationOrErrorRows = rows
    .map((row, index) => {
      if (row.kind === 'exploration' && row.count > 1) {
        const samples = (row.foldedCalls ?? (row.call ? [row.call] : []))
          .slice(0, 3)
          .map((call) => describeLatestToolCall(call))
          .filter((label): label is string => Boolean(label))
        return (
          <li key={row.id || index} className="truncate" data-codex-exploration-group={row.count}>
            <span>
              {t('components.native-chat.tool.stepsCount', '{{count}} steps', {
                count: row.count
              })}
            </span>
            {samples.length > 0 ? (
              <span className="ml-1.5 text-chat-foreground-faint/80">· {samples.join(', ')}</span>
            ) : null}
          </li>
        )
      }
      return renderCodexToolRow(row, index)
    })
    .filter((entry): entry is React.JSX.Element => entry !== null)

  return (
    <div data-native-timeline="codex">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg py-1 text-left text-sm hover:bg-accent/20"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {renderCodexProgress(title, live)}
        <span className="truncate text-chat-foreground-faint" title={detail}>
          {detail}
        </span>
        {renderCodexError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {renderCodexCompletion(duration)}
      </button>
      {open && explorationOrErrorRows.length > 0 ? (
        <ol className="border-l border-border pl-3 text-xs text-chat-foreground-faint">
          {explorationOrErrorRows}
        </ol>
      ) : null}
      {children}
    </div>
  )
}

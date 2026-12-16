import {
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  CircleMinus,
  FilePenLine,
  Globe,
  Layers,
  Plug,
  Search,
  Terminal,
  Wrench
} from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import {
  classifyHermesStep,
  type HermesStepCategory
} from '../../../../../../shared/native-chat/tools/hermes-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const hermesInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

function HermesIcon({
  category,
  state
}: {
  category: HermesStepCategory
  state: Activity['state']
}): React.JSX.Element {
  if (state === 'failed') {
    return <CircleAlert aria-hidden className="size-3.5 shrink-0 text-destructive" />
  }
  if (state === 'interrupted') {
    return <CircleMinus aria-hidden className="size-3.5 shrink-0 text-chat-foreground-faint" />
  }
  const cls = cn(
    'size-3.5 shrink-0',
    state === 'running' ? 'animate-pulse text-chat-foreground' : 'text-chat-foreground-faint'
  )
  switch (category) {
    case 'terminal':
      return <Terminal aria-hidden className={cls} />
    case 'patch':
      return <FilePenLine aria-hidden className={cls} />
    case 'exploration':
      return <Search aria-hidden className={cls} />
    case 'delegate':
      return <Bot aria-hidden className={cls} />
    case 'compress':
      return <Layers aria-hidden className={cls} />
    case 'web':
      return <Globe aria-hidden className={cls} />
    case 'mcp':
      return <Plug aria-hidden className={cls} />
    case 'tool':
      return <Wrench aria-hidden className={cls} />
  }
}

export function renderHermesProgress(
  title: string,
  summary: string,
  live: boolean
): React.JSX.Element {
  return live ? (
    <NativeChatThinkingMotion label={title} style="default" />
  ) : (
    <span className="truncate font-medium">{summary}</span>
  )
}

export function renderHermesCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="ml-auto shrink-0 text-xs tabular-nums text-chat-foreground-faint">
      {duration}
    </span>
  )
}

export function renderHermesError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive"
      data-hermes-error=""
    >
      {row.exitCode !== undefined ? (
        <code>exit {row.exitCode}</code>
      ) : (
        <CircleAlert aria-hidden className="size-3.5" />
      )}
    </span>
  )
}

export function renderHermesToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const category = classifyHermesStep(row)
  const preview = describeLatestToolCall(row.call) ?? row.call.name
  return (
    <li
      key={row.id || index}
      className="flex min-w-0 items-center gap-1.5 text-xs"
      data-hermes-step={category}
      data-hermes-state={row.state}
    >
      <HermesIcon category={category} state={row.state} />
      <span className="shrink-0 font-mono text-chat-foreground-faint">{row.call.name}:</span>
      <span className="min-w-0 truncate font-mono text-chat-foreground">{preview}</span>
      {row.exitCode !== undefined && row.state === 'failed' ? (
        <code className="shrink-0 text-destructive">exit {row.exitCode}</code>
      ) : null}
      {row.state === 'failed' && row.errorPreview ? (
        <span className="min-w-0 truncate text-destructive/90" title={row.errorPreview}>
          — {row.errorPreview}
        </span>
      ) : null}
      {row.state === 'completed' ? (
        <Check aria-hidden className="ml-auto size-3 shrink-0 text-chat-foreground-faint" />
      ) : null}
    </li>
  )
}

export function renderHermesHistorySummary(rows: readonly Activity[], summary: string): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

export function HermesTimelineRenderer({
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
    : renderHermesHistorySummary(rows, summary)

  const stepItems = rows
    .map((row, index) => renderHermesToolRow(row, index))
    .filter((entry): entry is React.JSX.Element => entry !== null)

  return (
    <div className="space-y-1" data-native-timeline="hermes">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left text-sm hover:bg-accent/20"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {renderHermesProgress(title, summary, live)}
        <span
          className="min-w-0 truncate font-mono text-xs text-chat-foreground-faint"
          title={detail}
        >
          {detail}
        </span>
        {renderHermesError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {renderHermesCompletion(duration)}
      </button>
      {open && stepItems.length > 0 ? (
        <ul
          className="ml-2 space-y-0.5 border-l border-border/70 pl-3"
          data-hermes-steps={stepItems.length}
        >
          {stepItems}
        </ul>
      ) : null}
      {children}
    </div>
  )
}

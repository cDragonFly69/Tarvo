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
  classifyDeepSeekHarnessStep,
  type DeepSeekHarnessStepCategory
} from '../../../../../../shared/native-chat/tools/deepseek-harness-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const deepSeekHarnessInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

function StepIcon({
  category,
  state
}: {
  category: DeepSeekHarnessStepCategory
  state: Activity['state']
}): React.JSX.Element {
  if (state === 'failed') {
    return <CircleAlert aria-hidden className="size-3.5 shrink-0 text-destructive" />
  }
  if (state === 'interrupted') {
    return <CircleMinus aria-hidden className="size-3.5 shrink-0 text-chat-foreground-faint" />
  }
  const className = cn(
    'size-3.5 shrink-0',
    state === 'running' ? 'animate-pulse text-chat-foreground' : 'text-chat-foreground-faint'
  )
  switch (category) {
    case 'exploration':
      return <Search aria-hidden className={className} />
    case 'file-change':
      return <FilePenLine aria-hidden className={className} />
    case 'command':
      return <Terminal aria-hidden className={className} />
    case 'plugin':
      return <Plug aria-hidden className={className} />
    case 'subagent':
      return <Bot aria-hidden className={className} />
    case 'compaction':
      return <Layers aria-hidden className={className} />
    case 'web-search':
      return <Globe aria-hidden className={className} />
    case 'tool':
      return <Wrench aria-hidden className={className} />
  }
}

export function renderDeepSeekHarnessProgress(
  title: string,
  _summary: string,
  live: boolean
): React.JSX.Element {
  return (
    <span className="shrink-0 font-medium">
      {live ? <NativeChatThinkingMotion label={title} style="deepseek" /> : title}
    </span>
  )
}

export function renderDeepSeekHarnessCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="ml-auto shrink-0 text-xs tabular-nums text-chat-foreground-faint">
      {duration}
    </span>
  )
}

export function renderDeepSeekHarnessError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive"
      data-dsh-error=""
    >
      {row.exitCode !== undefined ? (
        <code>exit {row.exitCode}</code>
      ) : (
        <CircleAlert aria-hidden className="size-3.5" />
      )}
    </span>
  )
}

export function renderDeepSeekHarnessToolRow(
  row: Activity,
  index: number
): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const category = classifyDeepSeekHarnessStep(row)
  const label = describeLatestToolCall(row.call) ?? row.call.name
  return (
    <li
      key={row.id || index}
      className="flex min-w-0 items-center gap-1.5 py-0.5 text-xs"
      data-dsh-step-category={category}
      data-dsh-step-state={row.state}
    >
      <StepIcon category={category} state={row.state} />
      <span className="min-w-0 truncate font-mono text-chat-foreground">{label}</span>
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

export function renderDeepSeekHarnessHistorySummary(
  rows: readonly Activity[],
  summary: string
): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

export function DeepSeekHarnessTimelineRenderer({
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
    : renderDeepSeekHarnessHistorySummary(rows, summary)

  const stepItems = rows
    .map((row, index) => renderDeepSeekHarnessToolRow(row, index))
    .filter((entry): entry is React.JSX.Element => entry !== null)

  return (
    <div className="space-y-1" data-native-timeline="deepseek-harness">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left text-sm hover:bg-accent/20"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {renderDeepSeekHarnessProgress(title, summary, live)}
        <span className="min-w-0 truncate text-xs text-chat-foreground-faint" title={detail}>
          {detail}
        </span>
        {renderDeepSeekHarnessError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {renderDeepSeekHarnessCompletion(duration)}
      </button>
      {open && stepItems.length > 0 ? (
        <ol className="ml-2 border-l border-border/80 pl-3" data-dsh-step-list={stepItems.length}>
          {stepItems}
        </ol>
      ) : null}
      {children}
    </div>
  )
}

import {
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  CircleMinus,
  FilePenLine,
  FileText,
  Globe,
  Image as ImageIcon,
  ListChecks,
  Plug,
  Search,
  Terminal,
  Wrench
} from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import {
  classifyCursorStep,
  type CursorStepCategory
} from '../../../../../../shared/native-chat/tools/cursor-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const cursorInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

function CursorIcon({
  category,
  state
}: {
  category: CursorStepCategory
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
    case 'plan':
      return <FileText aria-hidden className={cls} />
    case 'todo':
      return <ListChecks aria-hidden className={cls} />
    case 'task':
      return <Bot aria-hidden className={cls} />
    case 'edit':
      return <FilePenLine aria-hidden className={cls} />
    case 'read':
      return <Search aria-hidden className={cls} />
    case 'shell':
      return <Terminal aria-hidden className={cls} />
    case 'web':
      return <Globe aria-hidden className={cls} />
    case 'image':
      return <ImageIcon aria-hidden className={cls} />
    case 'mcp':
      return <Plug aria-hidden className={cls} />
    case 'tool':
      return <Wrench aria-hidden className={cls} />
  }
}

export function renderCursorProgress(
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

export function renderCursorCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="ml-auto shrink-0 text-xs tabular-nums text-chat-foreground-faint">
      {duration}
    </span>
  )
}

export function renderCursorError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive"
      data-cursor-error=""
    >
      {row.exitCode !== undefined ? (
        <code>exit {row.exitCode}</code>
      ) : (
        <CircleAlert aria-hidden className="size-3.5" />
      )}
    </span>
  )
}

export function renderCursorToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const category = classifyCursorStep(row)
  const label = describeLatestToolCall(row.call) ?? row.call.name
  return (
    <li
      key={row.id || index}
      className="flex min-w-0 items-center gap-1.5 text-xs"
      data-cursor-step={category}
      data-cursor-state={row.state}
    >
      <CursorIcon category={category} state={row.state} />
      <span className="min-w-0 truncate font-mono text-chat-foreground">{label}</span>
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

export function renderCursorHistorySummary(rows: readonly Activity[], summary: string): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

export function CursorTimelineRenderer({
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
  const editCount = rows.filter((row) => classifyCursorStep(row) === 'edit').length
  const stepItems = rows
    .map((row, index) => renderCursorToolRow(row, index))
    .filter((entry): entry is React.JSX.Element => entry !== null)

  return (
    <div className="space-y-1" data-native-timeline="cursor">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left text-sm hover:bg-accent/20"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {renderCursorProgress(title, summary, live)}
        {editCount > 0 ? (
          <span
            className="shrink-0 rounded bg-accent/35 px-1.5 py-0.25 text-[11px] text-chat-foreground-faint"
            data-cursor-edits={editCount}
          >
            {editCount} edits
          </span>
        ) : null}
        {renderCursorError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {renderCursorCompletion(duration)}
      </button>
      {open && stepItems.length > 0 ? (
        <ul className="space-y-0.5 pl-4" data-cursor-steps={stepItems.length}>
          {stepItems}
        </ul>
      ) : null}
      {children}
    </div>
  )
}

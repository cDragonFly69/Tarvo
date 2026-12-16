import {
  Bookmark,
  Check,
  ChevronRight,
  CircleAlert,
  CircleMinus,
  FilePenLine,
  Globe,
  ListChecks,
  Plug,
  Search,
  Terminal,
  Wrench
} from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import {
  classifyGeminiCliStep,
  type GeminiCliStepCategory
} from '../../../../../../shared/native-chat/tools/gemini-cli-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const geminiCliInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

function GeminiStepGlyph({
  category,
  state
}: {
  category: GeminiCliStepCategory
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
    case 'google-search':
      return <Globe aria-hidden className={cls} />
    case 'shell':
      return <Terminal aria-hidden className={cls} />
    case 'file-change':
      return <FilePenLine aria-hidden className={cls} />
    case 'exploration':
      return <Search aria-hidden className={cls} />
    case 'todo':
      return <ListChecks aria-hidden className={cls} />
    case 'memory':
      return <Bookmark aria-hidden className={cls} />
    case 'mcp':
      return <Plug aria-hidden className={cls} />
    case 'tool':
      return <Wrench aria-hidden className={cls} />
  }
}

export function renderGeminiCliProgress(
  title: string,
  _summary: string,
  live: boolean
): React.JSX.Element {
  return (
    <span className="shrink-0 font-medium">
      {live ? <NativeChatThinkingMotion label={title} style="gemini" /> : title}
    </span>
  )
}

export function renderGeminiCliCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="ml-auto shrink-0 text-xs tabular-nums text-chat-foreground-faint">
      {duration}
    </span>
  )
}

export function renderGeminiCliError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive"
      data-gemini-cli-error=""
    >
      <CircleAlert aria-hidden className="size-3.5" />
      {row.exitCode !== undefined ? <code>exit {row.exitCode}</code> : null}
    </span>
  )
}

export function renderGeminiCliToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const category = classifyGeminiCliStep(row)
  const label = describeLatestToolCall(row.call) ?? row.call.name
  return (
    <li
      key={row.id || index}
      className="flex min-w-0 items-center gap-1.5 py-0.5 text-xs"
      data-gemini-cli-step={category}
      data-gemini-cli-state={row.state}
    >
      <GeminiStepGlyph category={category} state={row.state} />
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

export function renderGeminiCliHistorySummary(rows: readonly Activity[], summary: string): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

export function GeminiCliTimelineRenderer({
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
    : renderGeminiCliHistorySummary(rows, summary)

  const stepItems = rows
    .map((row, index) => renderGeminiCliToolRow(row, index))
    .filter((entry): entry is React.JSX.Element => entry !== null)

  return (
    <div
      className="rounded-lg border border-chat-code-border bg-chat-code-surface px-2 py-1"
      data-native-timeline="gemini-cli"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 py-0.5 text-left text-sm"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {renderGeminiCliProgress(title, summary, live)}
        <span
          className="min-w-0 truncate font-mono text-xs text-chat-foreground-faint"
          title={detail}
        >
          {detail}
        </span>
        {renderGeminiCliError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {!live && failed === 0 && interrupted === 0 ? (
          <Check aria-hidden className="size-3.5 shrink-0 text-chat-foreground-faint" />
        ) : null}
        {renderGeminiCliCompletion(duration)}
      </button>
      {open && stepItems.length > 0 ? (
        <ul
          className="mt-1 border-t border-border/60 pt-1"
          data-gemini-cli-steps={stepItems.length}
        >
          {stepItems}
        </ul>
      ) : null}
      {children}
    </div>
  )
}

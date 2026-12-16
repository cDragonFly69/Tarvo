import {
  Check,
  ChevronRight,
  CircleAlert,
  CircleMinus,
  Eye,
  FilePenLine,
  Globe,
  Plug,
  Search,
  Terminal,
  Wrench
} from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import {
  classifyGitHubCopilotStep,
  type GitHubCopilotStepCategory
} from '../../../../../../shared/native-chat/tools/github-copilot-activity'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const githubCopilotInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

function CopilotIcon({
  category,
  state
}: {
  category: GitHubCopilotStepCategory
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
    case 'shell':
      return <Terminal aria-hidden className={cls} />
    case 'edit':
      return <FilePenLine aria-hidden className={cls} />
    case 'view':
      return <Eye aria-hidden className={cls} />
    case 'search':
      return <Search aria-hidden className={cls} />
    case 'github-mcp':
      return <Plug aria-hidden className={cls} />
    case 'web':
      return <Globe aria-hidden className={cls} />
    case 'tool':
      return <Wrench aria-hidden className={cls} />
  }
}

export function renderGitHubCopilotProgress(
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

export function renderGitHubCopilotCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="ml-auto shrink-0 text-xs tabular-nums text-chat-foreground-faint">
      {duration}
    </span>
  )
}

export function renderGitHubCopilotError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive"
      data-copilot-error=""
    >
      {row.exitCode !== undefined ? (
        <code>exit {row.exitCode}</code>
      ) : (
        <CircleAlert aria-hidden className="size-3.5" />
      )}
    </span>
  )
}

export function renderGitHubCopilotToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const category = classifyGitHubCopilotStep(row)
  const label = describeLatestToolCall(row.call) ?? row.call.name
  return (
    <li
      key={row.id || index}
      className="flex min-w-0 items-center gap-1.5 text-xs"
      data-copilot-step={category}
      data-copilot-state={row.state}
    >
      <CopilotIcon category={category} state={row.state} />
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

export function renderGitHubCopilotHistorySummary(
  rows: readonly Activity[],
  summary: string
): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

export function GitHubCopilotTimelineRenderer({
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
    : renderGitHubCopilotHistorySummary(rows, summary)
  const stepItems = rows
    .map((row, index) => renderGitHubCopilotToolRow(row, index))
    .filter((entry): entry is React.JSX.Element => entry !== null)

  return (
    <div className="space-y-1" data-native-timeline="github-copilot">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left text-sm hover:bg-accent/20"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {renderGitHubCopilotProgress(title, summary, live)}
        <span
          className="min-w-0 truncate font-mono text-xs text-chat-foreground-faint"
          title={detail}
        >
          {detail}
        </span>
        {renderGitHubCopilotError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {renderGitHubCopilotCompletion(duration)}
      </button>
      {open && stepItems.length > 0 ? (
        <ul
          className="space-y-0.5 border-l border-border/70 pl-3 ml-2"
          data-copilot-steps={stepItems.length}
        >
          {stepItems}
        </ul>
      ) : null}
      {children}
    </div>
  )
}

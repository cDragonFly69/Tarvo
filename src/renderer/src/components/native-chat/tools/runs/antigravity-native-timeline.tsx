import { useMemo } from 'react'
import { Bot, Check, ChevronRight, CircleAlert, CircleMinus, Dot, Globe } from 'lucide-react'
import { describeLatestToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import {
  extractAntigravityTimelineModel,
  type AntigravityPhase
} from '../../../../../../shared/native-chat/tools/antigravity-timeline-model'
import type { Activity } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { AntigravityArtifactRenderer } from './antigravity-artifact-renderer'
import { AntigravityTaskRenderer } from './antigravity-task-renderer'
import { cn } from '@/lib/class-names'
import type { RuntimeTimelineInteractionPolicy, TimelineProps } from './runtime-timelines'

export const antigravityInteractionPolicy: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: true,
  preserveUserDisclosure: true
}

const PHASE_LABELS: Readonly<Record<AntigravityPhase, string>> = {
  planning: 'Planning',
  researching: 'Researching',
  executing: 'Executing',
  verifying: 'Verifying',
  reviewing: 'Reviewing',
  completed: 'Completed'
}

export function renderAntigravityProgress(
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

export function renderAntigravityCompletion(duration: string | null): React.JSX.Element | null {
  if (!duration) {
    return null
  }
  return (
    <span className="ml-auto shrink-0 text-xs tabular-nums text-chat-foreground-faint">
      {duration}
    </span>
  )
}

export function renderAntigravityError(row: Activity | undefined): React.JSX.Element | null {
  if (!row || row.state !== 'failed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive"
      data-antigravity-error=""
    >
      <CircleAlert aria-hidden className="size-3.5" />
      {row.exitCode !== undefined ? <code>exit {row.exitCode}</code> : null}
    </span>
  )
}

export function renderAntigravityToolRow(row: Activity, index: number): React.JSX.Element | null {
  if (!row.call) {
    return null
  }
  const Icon =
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
      className="flex min-w-0 items-center gap-1.5 text-xs"
      data-antigravity-step-kind={row.kind}
      data-antigravity-step-state={row.state}
    >
      <Icon
        aria-hidden
        className={cn(
          'size-3.5 shrink-0',
          row.state === 'failed' && 'text-destructive',
          row.state === 'completed' && 'text-[var(--ag-success)]',
          row.state === 'running' && 'animate-pulse text-[var(--ag-accent)]'
        )}
      />
      <span className="min-w-0 truncate font-mono text-chat-foreground">{label}</span>
      {row.state === 'failed' && row.errorPreview ? (
        <span className="min-w-0 truncate text-destructive/90" title={row.errorPreview}>
          — {row.errorPreview}
        </span>
      ) : null}
    </li>
  )
}

export function renderAntigravityHistorySummary(
  rows: readonly Activity[],
  summary: string
): string {
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'interrupted') ??
    rows.at(-1)
  return (focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary
}

const EMPTY_BLOCKS = [] as const
const EMPTY_SUBAGENT_GROUPS = [] as const

export function AntigravityTimelineRenderer({
  rows,
  blocks = EMPTY_BLOCKS,
  subagentGroups = EMPTY_SUBAGENT_GROUPS,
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
  const model = useMemo(
    () => extractAntigravityTimelineModel(blocks, rows, live, subagentGroups),
    [blocks, rows, live, subagentGroups]
  )
  const focus =
    rows.findLast((row) => row.state === 'failed') ??
    rows.findLast((row) => row.state === 'running') ??
    rows.at(-1)
  const detail = live
    ? ((focus?.call ? describeLatestToolCall(focus.call) : undefined) ?? summary)
    : renderAntigravityHistorySummary(rows, summary)

  return (
    <div
      className="space-y-1.5"
      data-native-timeline="antigravity"
      data-antigravity-phase={model.currentPhase ?? undefined}
      data-antigravity-terminal-status={model.terminalStatus ?? undefined}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left text-sm hover:bg-accent/20"
      >
        <ChevronRight aria-hidden className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        {model.currentPhase ? (
          <span
            className="shrink-0 rounded-full border border-border/70 px-1.5 py-0.5 text-[11px] font-medium text-[var(--ag-accent)]"
            data-antigravity-phase-badge={model.currentPhase}
          >
            {PHASE_LABELS[model.currentPhase]}
          </span>
        ) : null}
        {renderAntigravityProgress(title, summary, live)}
        <span className="min-w-0 truncate text-xs text-chat-foreground-faint" title={detail}>
          {detail}
        </span>
        {renderAntigravityError(focus)}
        <NativeChatToolRunCallCounts failed={failed} interrupted={interrupted} />
        {!live && failed === 0 && interrupted === 0 ? (
          <Check aria-hidden className="size-3.5 shrink-0 text-[var(--ag-success)]" />
        ) : null}
        {renderAntigravityCompletion(duration)}
      </button>

      <AntigravityTaskRenderer tasks={model.tasks} />
      <AntigravityArtifactRenderer artifacts={model.artifacts} />

      {model.browserSteps.length > 0 ? (
        <div
          className="rounded-md border border-border/60 bg-accent/10 px-2.5 py-1.5 text-xs"
          data-antigravity-browser-steps={model.browserSteps.length}
        >
          <div className="mb-0.5 flex items-center gap-1.5 font-medium text-chat-foreground">
            <Globe aria-hidden className="size-3.5 text-[var(--ag-accent)]" />
            <span>Browser Agent</span>
          </div>
          <ul className="space-y-0.5">
            {model.browserSteps.map((step) => (
              <li
                key={step.id}
                className="flex min-w-0 items-center gap-1.5 text-chat-foreground-faint"
              >
                <span className="shrink-0 font-mono text-chat-foreground">{step.action}</span>
                {step.url ? (
                  <span className="min-w-0 truncate" title={step.url}>
                    {step.url}
                  </span>
                ) : null}
                {step.hasScreenshot ? <span className="shrink-0">[screenshot]</span> : null}
                {step.hasRecording ? <span className="shrink-0">[recording]</span> : null}
                {step.errorPreview ? (
                  <span className="truncate text-destructive">— {step.errorPreview}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {model.subagents.length > 0 ? (
        <div
          className="rounded-md border border-border/60 bg-accent/10 px-2.5 py-1.5 text-xs"
          data-antigravity-agent-manager={model.subagents.length}
        >
          <div className="mb-0.5 flex items-center gap-1.5 font-medium text-chat-foreground">
            <Bot aria-hidden className="size-3.5 text-[var(--ag-accent)]" />
            <span>Agent Manager</span>
            <span className="tabular-nums text-chat-foreground-faint">
              ({model.subagents.length})
            </span>
          </div>
          <ul className="space-y-0.5">
            {model.subagents.map((agent) => (
              <li key={agent.id} className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-chat-foreground">{agent.label}</span>
                <span className="ml-auto shrink-0 text-[11px] text-chat-foreground-faint">
                  {agent.state}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {open && model.phaseTrail.length > 1 ? (
        <div
          className="flex flex-wrap items-center gap-1 pl-2 text-[11px] text-chat-foreground-faint"
          data-antigravity-phase-trail={model.phaseTrail.join(',')}
        >
          {model.phaseTrail.map((phase, index) => (
            <span key={`${phase}-${index}`} className="rounded bg-accent/30 px-1.5 py-0.5">
              {PHASE_LABELS[phase]}
            </span>
          ))}
        </div>
      ) : null}

      {children}
    </div>
  )
}

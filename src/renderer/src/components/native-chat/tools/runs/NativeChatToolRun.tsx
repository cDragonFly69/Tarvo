import { runtimeTimelines } from './runtime-timelines'
import { useNativeChatAgent } from '../../native-chat-agent-context'
import { agentRuntimeId } from '../../../../../../shared/native-chat/agent-runtime'
import { runtimeActivityProjection } from '../../../../../../shared/native-chat/tools/runtime-activity'
import { NativeChatThinkingMotion } from '../../messages/reasoning/NativeChatThinkingMotion'
import { useContext, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { NativeChatTranscriptScrollContext } from '../../viewport/scroll/native-chat-transcript-scroll-context'
import { ChevronRight, CircleAlert, CircleMinus } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { recomputeOn } from '@/lib/recompute-on'
import {
  isToolCallBlock,
  type NativeChatBackgroundTaskBlock,
  type NativeChatBlock,
  type NativeChatSubagentGroupBlock,
  type NativeChatToolCallBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { isRenderableSubagentGroup } from '../../../../../../shared/native-chat/transcript/subagents/native-chat-subagent-summary'
import type { NativeChatDiffReveal } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import { nativeChatToolRunSentence } from './native-chat-tool-run-label'
import { NATIVE_CHAT_TOOL_ACTIVITY_COPY } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { nativeChatToolRunHeader } from '../../../../../../shared/native-chat/tools/native-chat-tool-run-header'
import { summarizeNativeChatToolRun } from '../../../../../../shared/native-chat/tools/native-chat-tool-run-categories'
import { formatToolDuration } from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import { nativeChatAskRunSubject } from '../../../../../../shared/native-chat/input/questions/native-chat-ask-row'
import { NativeChatAwaitingInputRow } from '../../prompts/NativeChatAwaitingInputRow'
import { NativeChatBackgroundTaskRun } from '../tasks/NativeChatBackgroundTaskRun'
import { NativeChatSubagentRun } from '../../subagents/NativeChatSubagentRun'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { NativeChatToolRunCategoryChips } from './NativeChatToolRunCategoryChips'
import { NativeChatBrowserRunPageButton } from './NativeChatBrowserPageButton'
import { NativeChatToolRunMemberList } from './NativeChatToolRunMemberList'
import { NativeChatImageAttachments } from '../../media/images/NativeChatImageAttachments'
import { nativeChatToolRunViewedImages } from '../../../../../../shared/native-chat/tools/native-chat-tool-viewed-images'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import { NativeChatThinkingGlyph } from '../../messages/reasoning/NativeChatThinkingGlyph'
import {
  nativeChatThinkingLabel,
  useNativeChatThinkingStyle
} from '../../messages/reasoning/native-chat-thinking-style'
import { useNativeChatToolRunDisclosure } from './use-native-chat-tool-run-disclosure'
import { NativeChatClassicToolRunHeader } from './NativeChatClassicToolRunHeader'

/** Insert keyed asides before their block or after the final block. */
export type NativeChatToolRunAsides = {
  before: ReadonlyMap<NativeChatBlock, readonly React.JSX.Element[]>
  after: readonly React.JSX.Element[]
}

/** Stable empty default: a fresh array literal per render breaks memoization. */
const NO_SUBAGENT_GROUPS: NativeChatSubagentGroupBlock[] = []
const NO_BACKGROUND_TASKS: NativeChatBackgroundTaskBlock[] = []

function countAsides(asides: NativeChatToolRunAsides | undefined): number {
  if (!asides) {
    return 0
  }
  let count = asides.after.length
  for (const list of asides.before.values()) {
    count += list.length
  }
  return count
}

export function NativeChatToolRun({
  blocks,
  previousTodoWrite,
  previousUpdatePlan,
  revealedDiff,
  onRevealDiff,
  subagentGroups = NO_SUBAGENT_GROUPS,
  onOpenSubagent,
  backgroundTasks = NO_BACKGROUND_TASKS,
  followsProse = true,
  expandSignal,
  activeTurnIsWorking,
  trailing,
  disclosureId,
  asides,
  runtimeContext
}: {
  blocks: NativeChatBlock[]
  previousTodoWrite?: NativeChatToolCallBlock
  previousUpdatePlan?: NativeChatToolCallBlock
  revealedDiff?: NativeChatDiffReveal
  onRevealDiff?: (element: HTMLElement) => void
  /** Spawn-group rosters that belong with this run's activity, one row each. */
  subagentGroups?: NativeChatSubagentGroupBlock[]
  /** Opens one of the rosters' subagents in its own view. */
  onOpenSubagent?: (agentId: string) => void
  /** Background tasks that belong with this run's activity, one row each. */
  backgroundTasks?: NativeChatBackgroundTaskBlock[]
  /** The row draws prose above this run, which the run then sits just under. */
  followsProse?: boolean
  /** Legacy view-level default; production native-chat entry points pass false. */
  expandSignal: boolean
  /** Structured lifecycle state, when available, keeps orphaned running calls from spinning. */
  activeTurnIsWorking?: boolean
  /** Only a working turn’s trailing run stays live; omitted means trailing for compatibility. */
  trailing?: boolean
  /** Remember disclosure by message id outside the windowed row’s lifetime. */
  disclosureId?: string
  asides?: NativeChatToolRunAsides
  runtimeContext?: RuntimeFileOperationArgs | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const thinkingStyle = useNativeChatThinkingStyle()
  const isAntigravity = useIsAntigravityNativeChat()
  const isGemini = thinkingStyle === 'gemini'
  // This row owns the language subscription for its tool, diff, and task labels.
  useTranslation()
  const spacing = followsProse ? 'mt-2' : undefined
  const transcriptScroll = useContext(NativeChatTranscriptScrollContext)

  // Share the renderability predicate with slot selection so childless groups cannot create empty margin wrappers.
  const subagentRows = subagentGroups
    .filter(isRenderableSubagentGroup)
    .map((group) => (
      <NativeChatSubagentRun
        key={group.groupId}
        block={group}
        disclosureId={disclosureId}
        onOpenSubagent={onOpenSubagent}
      />
    ))
  // Roster/task rows bypass tool-header hiding because they carry durable state beyond the originating turn.
  const standaloneRows = [
    ...subagentRows,
    ...backgroundTasks.map((task) => <NativeChatBackgroundTaskRun key={task.taskId} block={task} />)
  ]
  const {
    asks,
    work: headerBlocks,
    askIsActive,
    live,
    callCount,
    fallbackLabel: fallbackKey,
    latestCallLabel,
    iconName: settledHeaderIcon,
    succeeded: runSucceeded,
    failedCallCount,
    interruptedCallCount
  } = useMemo(
    () => nativeChatToolRunHeader(blocks, { activeTurnIsWorking, trailing }),
    [activeTurnIsWorking, blocks, trailing]
  )
  const runtime = agentRuntimeId(useNativeChatAgent())
  const slot = runtimeTimelines[runtime]
  const Timeline = slot.native ? slot.Timeline : null
  const projection = useMemo(
    () => (slot.native ? runtimeActivityProjection(slot.adapter, headerBlocks, live) : null),
    [slot, headerBlocks, live]
  )
  const thoughtCount = countAsides(asides)
  const summary = useMemo(
    () =>
      summarizeNativeChatToolRun(headerBlocks, {
        thoughtCount,
        outcome: { failedCallCount, interruptedCallCount }
      }),
    [failedCallCount, headerBlocks, interruptedCallCount, thoughtCount]
  )
  // Active and settled keys separate, so a working run opens and its completed summary folds on its own.
  const { open, setOpen } = useNativeChatToolRunDisclosure({
    disclosureId,
    live,
    expandSignal:
      expandSignal ||
      (slot.native && slot.interactionPolicy.keepOpenOnError && failedCallCount > 0),
    revealedDiff
  })
  const viewedImages = useMemo(() => nativeChatToolRunViewedImages(headerBlocks), [headerBlocks])
  const hasAskCall = asks.length > 0
  const askSubject = hasAskCall ? nativeChatAskRunSubject(asks) : null
  const showsHeader = !hasAskCall || callCount > 0
  // A single command is more recognizable than its category summary. Its words read translate(), so key it on `t`.
  const runSentence = recomputeOn([t], () => nativeChatToolRunSentence(headerBlocks, { live }))
  const fallbackLabel =
    fallbackKey === 'result'
      ? t('components.native-chat.tool.result', NATIVE_CHAT_TOOL_ACTIVITY_COPY.result)
      : t('components.native-chat.tool.callCount', '{{count}} tool calls', {
          count: callCount,
          defaultValue_one: '{{count}} tool call'
        })
  const title =
    summary.totalCalls > 0
      ? (nativeChatThinkingLabel(thinkingStyle, live, t) ??
        (live
          ? t('components.native-chat.tool.runLiveTitle', 'Thinking and executing')
          : t('components.native-chat.tool.runCompletedTitle', 'Finished thinking and executing')))
      : (runSentence ?? fallbackLabel)
  const stepLabel =
    summary.stepCount > 0
      ? live
        ? t('components.native-chat.tool.stepCount', 'Step {{value0}}', {
            value0: summary.stepCount
          })
        : t('components.native-chat.tool.stepsCount', '{{count}} steps', {
            count: summary.stepCount,
            defaultValue_one: '{{count}} step'
          })
      : null
  const durationLabel =
    summary.durationMs === null
      ? null
      : formatToolDuration(summary.durationMs, (value0) =>
          t('components.native-chat.tool.milliseconds', '{{value0}}ms', { value0 })
        )
  const settledFailed = !live && failedCallCount > 0

  // Standalone rosters/tasks have no tool calls for a header to summarize.
  if (blocks.length === 0) {
    return standaloneRows.length > 0 ? <div className={spacing}>{standaloneRows}</div> : null
  }

  const members = (
    <NativeChatExpandable open={open && showsHeader}>
      <div className={cn('mt-1', isGemini ? 'pl-2.5' : 'pl-1')}>
        <NativeChatToolRunMemberList
          blocks={blocks}
          headerBlocks={headerBlocks}
          asides={asides}
          previousTodoWrite={previousTodoWrite}
          previousUpdatePlan={previousUpdatePlan}
          revealedDiff={revealedDiff}
          onRevealDiff={onRevealDiff}
          disclosureId={disclosureId}
          live={live}
          classic={isGemini}
        />
      </div>
    </NativeChatExpandable>
  )
  const toggle = () => {
    if (!open && !live) {
      transcriptScroll?.readerLeavesEnd()
    }
    setOpen(!open)
  }
  return (
    <div
      data-agent-runtime={runtime}
      className={spacing}
      data-native-chat-tool-run-wrap=""
      data-native-chat-thinking={thinkingStyle}
    >
      {standaloneRows}
      {hasAskCall ? (
        <NativeChatAwaitingInputRow
          subject={askSubject}
          pending={askIsActive}
          disclosureKey={disclosureId === undefined ? undefined : `ask:${disclosureId}`}
          // A grouped ask here still names only its count.
          listsQuestions={false}
        />
      ) : null}
      {!showsHeader ? null : Timeline && projection ? (
        <Timeline
          rows={projection.rows}
          hiddenRunningCount={projection.hiddenRunningCount}
          blocks={headerBlocks}
          subagentGroups={subagentGroups}
          live={live}
          open={open}
          toggle={toggle}
          title={title}
          summary={runSentence ?? fallbackLabel}
          duration={durationLabel}
          failed={failedCallCount}
          interrupted={interruptedCallCount}
        >
          <NativeChatBrowserRunPageButton calls={headerBlocks.filter(isToolCallBlock)} />
          {members}
        </Timeline>
      ) : isGemini ? (
        <NativeChatClassicToolRunHeader
          isAntigravity={isAntigravity}
          live={live}
          open={open}
          onToggle={toggle}
          settledHeaderIcon={settledHeaderIcon}
          title={runSentence ?? fallbackLabel}
          latestCallLabel={latestCallLabel}
          failedCallCount={failedCallCount}
          interruptedCallCount={interruptedCallCount}
          runSucceeded={runSucceeded}
          headerBlocks={headerBlocks}
        />
      ) : (
        <div className="flex items-start gap-1 rounded-lg transition-colors hover:bg-accent/20">
          {/* Keep one header across live/settled states; leading chevron signals expandability. */}
          <button
            type="button"
            onClick={toggle}
            className="group/tool-run flex min-h-7 min-w-0 flex-1 flex-col gap-0.5 rounded-lg px-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-expanded={open}
            aria-live="polite"
            data-native-chat-tool-run-header=""
            data-native-chat-tool-run-state={live ? 'live' : 'settled'}
          >
            <span className="flex w-full min-w-0 items-center gap-1.5">
              <span className="flex h-[1lh] shrink-0 items-center">
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'size-3.5 shrink-0 text-chat-foreground-faint transition-transform motion-reduce:transition-none',
                    open && 'rotate-90'
                  )}
                />
              </span>
              <span className="flex h-[1lh] shrink-0 items-center">
                {live ? null : runSucceeded ? (
                  <NativeChatThinkingGlyph
                    style={thinkingStyle}
                    sparkleClassName="size-3.5 text-[var(--chat-tool-read)]"
                  />
                ) : settledFailed ? (
                  <CircleAlert aria-hidden className="size-3.5 text-destructive" />
                ) : (
                  <CircleMinus aria-hidden className="size-3.5 text-chat-foreground-faint" />
                )}
              </span>
              {/* Keep the collapsed header bounded; the tool detail carries the full command. */}
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
                <span
                  className={cn(
                    'min-w-0 max-w-full truncate text-sm font-medium transition-colors',
                    !live && 'text-chat-foreground-strong'
                  )}
                  title={runSentence ?? fallbackLabel}
                  data-native-chat-tool-run-title=""
                >
                  {live ? <NativeChatThinkingMotion label={title} style={thinkingStyle} /> : title}
                </span>
                {stepLabel ? (
                  <span
                    className="shrink-0 text-xs tabular-nums text-chat-foreground-faint"
                    data-native-chat-tool-run-steps=""
                  >
                    {stepLabel}
                  </span>
                ) : null}
                <NativeChatToolRunCategoryChips categories={summary.categories} />
                <NativeChatToolRunCallCounts
                  failed={failedCallCount}
                  interrupted={interruptedCallCount}
                />
              </span>
              {durationLabel ? (
                <span
                  className="ml-auto shrink-0 self-center pl-1 text-xs tabular-nums text-chat-foreground-faint"
                  data-native-chat-tool-run-duration=""
                >
                  {durationLabel}
                </span>
              ) : null}
            </span>
            {latestCallLabel && !open ? (
              <span className="flex w-full min-w-0 items-center gap-1.5 pl-5">
                {live ? (
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full bg-[var(--chat-timeline-accent,var(--chat-tool-read))] animate-pulse motion-reduce:animate-none"
                  />
                ) : null}
                <span
                  className="min-w-0 truncate font-mono text-xs text-chat-foreground-faint"
                  title={latestCallLabel}
                >
                  {latestCallLabel}
                </span>
              </span>
            ) : null}
          </button>
          <NativeChatBrowserRunPageButton calls={headerBlocks.filter(isToolCallBlock)} />
        </div>
      )}
      {/* A read's result is the image the agent saw, so it shows without opening the run. */}
      <NativeChatImageAttachments
        blocks={viewedImages}
        runtimeContext={runtimeContext}
        className="mb-0 mt-1"
      />
      {!Timeline ? members : null}
    </div>
  )
}

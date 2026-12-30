import { useContext, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { recomputeOn } from '@/lib/recompute-on'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { agentRuntimeId } from '../../../../../../shared/native-chat/agent-runtime'
import {
  isToolCallBlock,
  type NativeChatBackgroundTaskBlock,
  type NativeChatBlock,
  type NativeChatSubagentGroupBlock,
  type NativeChatToolCallBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatAskRunSubject } from '../../../../../../shared/native-chat/input/questions/native-chat-ask-row'
import {
  NATIVE_CHAT_TOOL_ACTIVITY_COPY,
  selectActiveToolCall
} from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { formatToolDuration } from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import { nativeChatToolRunHeader } from '../../../../../../shared/native-chat/tools/native-chat-tool-run-header'
import { summarizeNativeChatToolRun } from '../../../../../../shared/native-chat/tools/native-chat-tool-run-categories'
import { nativeChatToolRunViewedImages } from '../../../../../../shared/native-chat/tools/native-chat-tool-viewed-images'
import type { NativeChatDiffReveal } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import { isRenderableSubagentGroup } from '../../../../../../shared/native-chat/transcript/subagents/native-chat-subagent-summary'
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { NativeChatImageAttachments } from '../../media/images/NativeChatImageAttachments'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { useNativeChatThinkingStyle } from '../../messages/reasoning/native-chat-thinking-style'
import { useNativeChatAgent } from '../../native-chat-agent-context'
import { NativeChatAwaitingInputRow } from '../../prompts/NativeChatAwaitingInputRow'
import { NativeChatSubagentRun } from '../../subagents/NativeChatSubagentRun'
import { NativeChatTranscriptScrollContext } from '../../viewport/scroll/native-chat-transcript-scroll-context'
import { NativeChatBackgroundTaskRun } from '../tasks/NativeChatBackgroundTaskRun'
import { NativeChatBrowserRunPageButton } from './NativeChatBrowserPageButton'
import { NativeChatToolRunMemberList } from './NativeChatToolRunMemberList'
import { nativeChatSettledRunSummary } from './native-chat-tool-run-label'
import {
  nativeChatToolRunAsideCount,
  nativeChatToolRunSegmentSeconds
} from './native-chat-tool-run-duration'
import { NativeChatStepListContext } from './native-chat-step-list-context'
import { useNativeChatToolRunDisclosure } from './use-native-chat-tool-run-disclosure'
import { WorkLogButton, WorkLogList } from './WorkLog'

/** Insert keyed asides before their block or after the final block. */
export type NativeChatToolRunAsides = {
  thoughtDurationMs?: number
  before: ReadonlyMap<NativeChatBlock, readonly React.JSX.Element[]>
  after: readonly React.JSX.Element[]
}

/** Stable empty default: a fresh array literal per render breaks memoization. */
const NO_SUBAGENT_GROUPS: NativeChatSubagentGroupBlock[] = []
const NO_BACKGROUND_TASKS: NativeChatBackgroundTaskBlock[] = []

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
  runtimeContext,
  segmentStartedAt,
  segmentCompletedAt
}: {
  /** This segment's own start/completion stamps, for independent history durations. */
  segmentStartedAt?: number | null
  segmentCompletedAt?: number | null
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
  const locale = useIntlLocale()
  const thinkingStyle = useNativeChatThinkingStyle()
  // This row owns the language subscription for its tool, diff, and task labels.
  useTranslation()
  const spacing = followsProse ? 'mt-2' : undefined
  const transcriptScroll = useContext(NativeChatTranscriptScrollContext)
  const inStepList = useContext(NativeChatStepListContext)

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
    failedCallCount,
    interruptedCallCount
  } = useMemo(
    () => nativeChatToolRunHeader(blocks, { activeTurnIsWorking, trailing }),
    [activeTurnIsWorking, blocks, trailing]
  )
  // The running turn's last steps stay in view, as do those of a turn whose bar already sums them up.
  const inProgress = activeTurnIsWorking === true && trailing !== false
  const asSteps = inProgress || inStepList
  // The status line under the turn names the running call; the list holds what came before it.
  const runningCall = inProgress
    ? selectActiveToolCall(headerBlocks, { activeTurnIsWorking: true })
    : null
  const runtime = agentRuntimeId(useNativeChatAgent())
  const thoughtCount = nativeChatToolRunAsideCount(asides)
  const summary = useMemo(
    () =>
      summarizeNativeChatToolRun(headerBlocks, {
        thoughtCount,
        outcome: { failedCallCount, interruptedCallCount }
      }),
    [failedCallCount, headerBlocks, interruptedCallCount, thoughtCount]
  )
  const { open, setOpen } = useNativeChatToolRunDisclosure({
    disclosureId,
    live: false,
    expandSignal,
    revealedDiff
  })
  const viewedImages = useMemo(() => nativeChatToolRunViewedImages(headerBlocks), [headerBlocks])
  const hasAskCall = asks.length > 0
  const askSubject = hasAskCall ? nativeChatAskRunSubject(asks) : null
  const showsHeader = !hasAskCall || callCount > 0

  // Standalone rosters/tasks have no tool calls for a header to summarize.
  if (blocks.length === 0 && !thoughtCount) {
    return standaloneRows.length > 0 ? <div className={spacing}>{standaloneRows}</div> : null
  }

  const fallbackLabel = thoughtCount
    ? t('components.native-chat.historyThought', 'Thought')
    : fallbackKey === 'result'
      ? t('components.native-chat.tool.result', NATIVE_CHAT_TOOL_ACTIVITY_COPY.result)
      : t('components.native-chat.tool.callCount', '{{count}} tool calls', {
          count: callCount,
          defaultValue_one: '{{count}} tool call'
        })
  const segmentSeconds = nativeChatToolRunSegmentSeconds(segmentStartedAt, segmentCompletedAt)
  const duration =
    segmentSeconds != null
      ? formatNativeChatDuration(segmentSeconds)
      : formatToolDuration(summary.durationMs ?? asides?.thoughtDurationMs, (value0) =>
          t('components.native-chat.tool.milliseconds', '{{value0}}ms', { value0 })
        )
  const toggle = () => {
    if (!open) {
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
      {showsHeader ? (
        <div className="flex min-w-0 items-center gap-1 text-chat-foreground-faint">
          {asSteps ? null : (
            <WorkLogButton
              aria-expanded={open}
              onClick={toggle}
              data-native-chat-tool-run-header=""
              data-native-chat-tool-run-state={live ? 'live' : 'settled'}
              data-native-chat-activity-summary=""
              label={recomputeOn([t], () =>
                nativeChatSettledRunSummary({
                  blocks: headerBlocks,
                  duration,
                  fallback: fallbackLabel,
                  locale,
                  t
                })
              )}
              trailing={
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
                    open && 'rotate-90'
                  )}
                />
              }
            />
          )}
          <NativeChatBrowserRunPageButton calls={headerBlocks.filter(isToolCallBlock)} />
        </div>
      ) : null}
      {/* A read's result is the image the agent saw, so it shows without opening the run. */}
      <NativeChatImageAttachments
        blocks={viewedImages}
        runtimeContext={runtimeContext}
        className="mb-0 mt-1"
      />
      <WorkLogList indented={!asSteps}>
        <NativeChatExpandable open={(asSteps || open) && showsHeader}>
          <NativeChatToolRunMemberList
            blocks={blocks}
            headerBlocks={headerBlocks}
            asides={asides}
            previousTodoWrite={previousTodoWrite}
            previousUpdatePlan={previousUpdatePlan}
            revealedDiff={revealedDiff}
            onRevealDiff={onRevealDiff}
            disclosureId={disclosureId}
            runningCall={runningCall}
            foldsEarlier={asSteps}
          />
        </NativeChatExpandable>
      </WorkLogList>
    </div>
  )
}

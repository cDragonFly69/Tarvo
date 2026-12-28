import { ThinkingIcon } from '../../messages/reasoning/NativeChatThinkingGlyph'
import { GrokBuildProgress } from '../../grok/GrokBuildProgress'
import { formatGrokBuildDuration } from '../../grok/grok-build-duration'
import { DeepSeekActivity, DeepSeekAnalysis } from '../../messages/reasoning/DeepSeekActivity'
import { resolveNativeChatToolRunLook } from '../../messages/reasoning/native-chat-activity-phase'
import { WorkLogButton, WorkLogList, ActivityShimmerOverlay } from './WorkLog'
import { NativeChatClassicToolRunHeader } from './NativeChatClassicToolRunHeader'
import { useIsAntigravityNativeChat, useNativeChatAgent } from '../../native-chat-agent-context'
import { agentRuntimeId } from '../../../../../../shared/native-chat/agent-runtime'
import { useContext, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { NativeChatTranscriptScrollContext } from '../../viewport/scroll/native-chat-transcript-scroll-context'
import { ChevronRight, Wrench } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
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
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { nativeChatAskRunSubject } from '../../../../../../shared/native-chat/input/questions/native-chat-ask-row'
import { NativeChatAwaitingInputRow } from '../../prompts/NativeChatAwaitingInputRow'
import { NativeChatBackgroundTaskRun } from '../tasks/NativeChatBackgroundTaskRun'
import { NativeChatSubagentRun } from '../../subagents/NativeChatSubagentRun'
import { NativeChatBrowserRunPageButton } from './NativeChatBrowserPageButton'
import { NativeChatToolRunMemberList } from './NativeChatToolRunMemberList'
import { NativeChatImageAttachments } from '../../media/images/NativeChatImageAttachments'
import { nativeChatToolRunViewedImages } from '../../../../../../shared/native-chat/tools/native-chat-tool-viewed-images'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import {
  hasPhasedThinkingIcon,
  nativeChatThinkingLabel,
  useNativeChatThinkingStyle
} from '../../messages/reasoning/native-chat-thinking-style'
import { useNativeChatToolRunDisclosure } from './use-native-chat-tool-run-disclosure'
import {
  nativeChatToolRunAsideCount,
  nativeChatToolRunSegmentSeconds,
  nativeChatToolRunTurnSeconds
} from './native-chat-tool-run-duration'
import { useNativeChatElapsedSeconds } from '../../conversation/turns/use-native-chat-elapsed-seconds'
import { NativeChatWorkRunStreamedContext } from './use-native-chat-work-run'
import { NativeChatActivityPreview } from './NativeChatActivityPreview'
import { nativeChatToolRunPreviewEntries } from './native-chat-tool-run-preview'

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
  turnStartedAt,
  turnWorkedSeconds,
  turnEndedAt,
  segmentStartedAt,
  segmentCompletedAt
}: {
  turnStartedAt?: number | null
  turnWorkedSeconds?: number | null
  turnEndedAt?: number | null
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
  const isAntigravity = useIsAntigravityNativeChat()
  const grok = thinkingStyle === 'grok'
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
  const thoughtCount = nativeChatToolRunAsideCount(asides)
  const summary = useMemo(
    () =>
      summarizeNativeChatToolRun(headerBlocks, {
        thoughtCount,
        outcome: { failedCallCount, interruptedCallCount }
      }),
    [failedCallCount, headerBlocks, interruptedCallCount, thoughtCount]
  )
  // Classic Antigravity runs stay expanded by default; WorkLog follows the reader instead.
  const { open, setOpen } = useNativeChatToolRunDisclosure({
    disclosureId,
    live: (isAntigravity || grok) && live,
    expandSignal,
    revealedDiff,
    defaultOpen: isAntigravity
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
  const durationMs = summary.durationMs ?? asides?.thoughtDurationMs
  const durationLabel =
    durationMs === undefined
      ? null
      : formatToolDuration(durationMs, (value0) =>
          t('components.native-chat.tool.milliseconds', '{{value0}}ms', { value0 })
        )
  const liveElapsedSeconds = useNativeChatElapsedSeconds(
    segmentStartedAt ?? turnStartedAt ?? null,
    live
  )
  const streamedMembers = useContext(NativeChatWorkRunStreamedContext)
  const previewEntries = useMemo(
    () =>
      isAntigravity ? [] : nativeChatToolRunPreviewEntries(headerBlocks, asides, streamedMembers),
    [asides, headerBlocks, isAntigravity, streamedMembers]
  )
  const latestThoughtText =
    previewEntries.findLast((entry) => entry.kind === 'thought')?.text ?? null
  const thinkingDetail =
    latestThoughtText ?? nativeChatThinkingLabel(thinkingStyle, live, t).replace(/\s*…\s*$/u, '')
  const recordedTurnSeconds = nativeChatToolRunTurnSeconds({
    turnWorkedSeconds,
    turnStartedAt,
    turnEndedAt
  })
  const recordedSegmentSeconds = nativeChatToolRunSegmentSeconds(
    segmentStartedAt,
    segmentCompletedAt
  )
  const liveDurationLabel = live ? formatNativeChatDuration(liveElapsedSeconds) : null
  const liveLabelText = runSentence ?? (thoughtCount ? thinkingDetail : fallbackLabel)
  const settledDuration =
    recordedTurnSeconds != null
      ? formatNativeChatDuration(recordedTurnSeconds)
      : recordedSegmentSeconds != null
        ? formatNativeChatDuration(recordedSegmentSeconds)
        : durationLabel
  const settledTitle = settledDuration
    ? t('components.native-chat.status.workedForSummary', 'Worked for {{value0}}', {
        value0: settledDuration
      })
    : t('components.native-chat.status.worked', 'Worked')
  const settledDetail = runSentence ?? (thoughtCount ? thinkingDetail : fallbackLabel)
  const settledLabelText = `${settledTitle} · ${
    locale.toLowerCase().startsWith('zh')
      ? settledDetail.replace(/^(?:正在|已)/u, '')
      : settledDetail
  }`

  const usesPhasedActivityIcon = hasPhasedThinkingIcon(thinkingStyle)
  const toolRunLook = useMemo(
    () =>
      live && usesPhasedActivityIcon
        ? resolveNativeChatToolRunLook(headerBlocks, { activeTurnIsWorking })
        : { phase: 'reasoning' as const },
    [activeTurnIsWorking, headerBlocks, live, usesPhasedActivityIcon]
  )

  // Standalone rosters/tasks have no tool calls for a header to summarize.
  if (blocks.length === 0 && !thoughtCount) {
    return standaloneRows.length > 0 ? <div className={spacing}>{standaloneRows}</div> : null
  }

  const deepSeek = thinkingStyle === 'deepseek'
  const finished = deepSeek && !live && !failedCallCount && !interruptedCallCount
  const memberList = (
    <NativeChatToolRunMemberList
      blocks={blocks}
      headerBlocks={headerBlocks}
      asides={asides}
      previousTodoWrite={previousTodoWrite}
      previousUpdatePlan={previousUpdatePlan}
      revealedDiff={revealedDiff}
      onRevealDiff={onRevealDiff}
      disclosureId={disclosureId}
      classic={isAntigravity}
    />
  )
  const memberRows = (
    <div className={cn(isAntigravity ? 'mt-1 pl-2.5' : 'work-log-scroll-fade scrollbar-sleek')}>
      {memberList}
    </div>
  )
  const members = (
    <NativeChatExpandable open={open && showsHeader}>
      {finished && !isAntigravity ? <DeepSeekAnalysis>{memberRows}</DeepSeekAnalysis> : memberRows}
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
      {!showsHeader ? null : isAntigravity ? (
        <NativeChatClassicToolRunHeader
          isAntigravity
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
        <div className="flex min-w-0 flex-1 flex-col text-chat-foreground-faint" data-work-log="">
          <div className={cn('flex items-center gap-1', finished && 'w-fit max-w-full')}>
            <WorkLogButton
              aria-expanded={open}
              onClick={toggle}
              data-native-chat-tool-run-header=""
              data-native-chat-tool-run-state={live ? 'live' : 'settled'}
              data-native-chat-activity-summary=""
              icon={
                grok || deepSeek ? undefined : live ? (
                  usesPhasedActivityIcon ? (
                    <ThinkingIcon agentStyle={thinkingStyle} {...toolRunLook} live />
                  ) : thoughtCount ? (
                    <ThinkingIcon agentStyle={thinkingStyle} />
                  ) : (
                    <Wrench aria-hidden strokeWidth={1.7} className="size-4.5" />
                  )
                ) : undefined
              }
              label={
                grok ? (
                  <GrokBuildProgress
                    live={live}
                    label={
                      live
                        ? liveLabelText
                        : recordedTurnSeconds != null
                          ? t('components.native-chat.grok.worked', 'Finished in {{duration}}', {
                              duration: formatGrokBuildDuration(recordedTurnSeconds, locale)
                            })
                          : recordedSegmentSeconds != null
                            ? t('components.native-chat.grok.worked', 'Finished in {{duration}}', {
                                duration: formatGrokBuildDuration(recordedSegmentSeconds, locale)
                              })
                            : t('components.native-chat.grok.finished', 'Finished')
                    }
                    seconds={live ? liveElapsedSeconds : null}
                  />
                ) : deepSeek && (live || finished) ? (
                  <DeepSeekActivity
                    live={live}
                    seconds={
                      live
                        ? liveElapsedSeconds
                        : (recordedTurnSeconds ??
                          recordedSegmentSeconds ??
                          (durationMs == null ? null : durationMs / 1000))
                    }
                    activity={live && callCount ? (runSentence ?? fallbackLabel) : undefined}
                  />
                ) : live ? (
                  <>
                    <span className="relative inline-block overflow-hidden align-bottom">
                      {liveLabelText}
                      <ActivityShimmerOverlay>{liveLabelText}</ActivityShimmerOverlay>
                    </span>
                    {liveDurationLabel && (
                      <span className="font-normal text-chat-time tabular-nums">
                        {' '}
                        · {liveDurationLabel}
                      </span>
                    )}
                  </>
                ) : (
                  <span>{settledLabelText}</span>
                )
              }
              trailing={
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
                    deepSeek ? (open ? '-rotate-90' : 'rotate-90') : open && 'rotate-90'
                  )}
                />
              }
            />
            <NativeChatBrowserRunPageButton calls={headerBlocks.filter(isToolCallBlock)} />
          </div>
          <NativeChatActivityPreview
            entries={previewEntries}
            open={!grok && live && !open && showsHeader}
            className={cn(
              'ps-5.5',
              usesPhasedActivityIcon &&
                '[&_[data-native-chat-activity-preview-row=thought]]:ps-2.5',
              deepSeek && '[&_[data-native-chat-activity-preview-row=thought]]:ps-1'
            )}
            plainThought={usesPhasedActivityIcon || deepSeek}
          />
        </div>
      )}
      {/* A read's result is the image the agent saw, so it shows without opening the run. */}
      <NativeChatImageAttachments
        blocks={viewedImages}
        runtimeContext={runtimeContext}
        className="mb-0 mt-1"
      />
      {isAntigravity ? members : <WorkLogList>{members}</WorkLogList>}
    </div>
  )
}

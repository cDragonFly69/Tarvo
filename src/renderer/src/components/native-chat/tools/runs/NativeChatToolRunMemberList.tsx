import { useCallback, useContext, useMemo } from 'react'
import { cn } from '@/lib/class-names'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatDiffCard } from '../diffs/NativeChatDiffCard'
import { NativeChatTaskList } from '../tasks/NativeChatTaskList'
import { NativeChatTurnTaskSummaryContext } from '../tasks/native-chat-turn-task-summary-context'
import { NativeChatToolLine } from '../lines/NativeChatToolLine'
import type { NativeChatDiffReveal } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { NativeChatToolRunAsides } from './NativeChatToolRun'
import { buildNativeChatToolRunRows, type NativeChatToolRunRow } from './native-chat-tool-run-rows'
import { NativeChatToolRunMembers } from './NativeChatToolRunMembers'
import {
  MIN_FOLDED_STEPS,
  NativeChatEarlierStepsToggle,
  RECENT_STEP_COUNT
} from './NativeChatEarlierStepsToggle'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { mergeSettledThoughts } from './use-native-chat-work-run'

function isCallRow(row: NativeChatToolRunRow, call: NativeChatToolCallBlock): boolean {
  return (row.kind === 'line' && row.block === call) || (row.kind === 'edit' && row.call === call)
}

/** Mount only while expanded so collapsed runs avoid member pairing and diff work. */
export function NativeChatToolRunMemberList({
  blocks,
  headerBlocks,
  previousTodoWrite,
  previousUpdatePlan,
  revealedDiff,
  onRevealDiff,
  disclosureId,
  asides,
  runningCall = null,
  foldsEarlier = false
}: {
  /** Every tool block of the run; `headerBlocks` is those minus its asks. */
  blocks: NativeChatBlock[]
  headerBlocks: NativeChatBlock[]
  /** Rows the transcript draws among the calls, such as the thoughts between them. */
  asides?: NativeChatToolRunAsides
  previousTodoWrite?: NativeChatToolCallBlock
  previousUpdatePlan?: NativeChatToolCallBlock
  revealedDiff?: NativeChatDiffReveal
  onRevealDiff?: (element: HTMLElement) => void
  disclosureId?: string
  /** Named by the turn's status line, so it takes no row here until it ends. */
  runningCall?: NativeChatToolCallBlock | null
  /** Keep only the newest steps in view, with the earlier ones one click away. */
  foldsEarlier?: boolean
}): React.JSX.Element {
  const taskListInSummary = useContext(NativeChatTurnTaskSummaryContext)
  // One flat keyed row list with or without asides, so a row gaining its first never remounts a line.
  const rows = useMemo(
    () =>
      buildNativeChatToolRunRows({
        blocks,
        headerBlocks,
        asides,
        taskListInSummary,
        previousTodoWrite,
        previousUpdatePlan
      }),
    [asides, blocks, headerBlocks, taskListInSummary, previousTodoWrite, previousUpdatePlan]
  )

  const steps = useMemo(
    () =>
      mergeSettledThoughts(runningCall ? rows.filter((row) => !isCallRow(row, runningCall)) : rows),
    [rows, runningCall]
  )
  const earlier = useNativeChatDisclosure(
    disclosureId === undefined ? undefined : `earlier-steps:${disclosureId}`,
    false
  )
  const earlierCount = foldsEarlier ? steps.length - RECENT_STEP_COUNT : 0
  const folds = earlierCount >= MIN_FOLDED_STEPS && !revealedDiff
  const shownSteps = useMemo(
    () => (folds && !earlier.open ? steps.slice(earlierCount) : steps),
    [earlier.open, earlierCount, folds, steps]
  )

  const renderRow = useCallback(
    (row: NativeChatToolRunRow): React.ReactNode => {
      switch (row.kind) {
        case 'aside':
          return row.element
        case 'tasks':
          return (
            <NativeChatTaskList
              {...row.taskList}
              disclosureKey={
                disclosureId === undefined ? undefined : `tasks:${disclosureId}:${row.key}`
              }
            />
          )
        case 'edit':
          return row.files.map((file, fileIndex) => (
            <NativeChatDiffCard
              key={`${row.editKey}:${fileIndex}`}
              file={file}
              revealSignal={
                revealedDiff?.editKey === row.editKey && revealedDiff.fileIndex === fileIndex
                  ? revealedDiff.requestId
                  : undefined
              }
              onReveal={onRevealDiff}
              disclosureKey={
                disclosureId === undefined
                  ? undefined
                  : `diff:${disclosureId}:${row.editKey}:${fileIndex}`
              }
            />
          ))
        case 'line':
          return (
            <NativeChatToolLine
              block={row.block}
              result={row.result}
              disclosureKey={
                disclosureId === undefined ? undefined : `line:${disclosureId}:${row.lineIdentity}`
              }
            />
          )
      }
    },
    [disclosureId, onRevealDiff, revealedDiff]
  )

  return (
    <>
      {folds ? (
        <NativeChatEarlierStepsToggle
          count={earlierCount}
          open={earlier.open}
          onToggle={() => earlier.setOpen(!earlier.open)}
        />
      ) : null}
      <div
        // Folded steps are few and stay whole; an opened list scrolls within itself.
        className={cn((!foldsEarlier || earlier.open) && 'work-log-scroll-fade scrollbar-sleek')}
      >
        <NativeChatToolRunMembers
          rows={shownSteps}
          renderRow={renderRow}
          measurementKey={disclosureId}
          revealRowKey={revealedDiff ? `edit:${revealedDiff.editKey}` : undefined}
        />
      </div>
    </>
  )
}

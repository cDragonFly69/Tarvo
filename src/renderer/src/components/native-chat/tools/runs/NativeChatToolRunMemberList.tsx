import { useCallback, useContext, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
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
import { mergeSettledThoughts } from './use-native-chat-work-run'

const MIN_PASSED_ROWS_TO_COLLAPSE = 4

function isFailedLineRow(row: NativeChatToolRunRow): boolean {
  return row.kind === 'line' && row.result?.isError === true
}

function isPassedLineRow(row: NativeChatToolRunRow): boolean {
  return row.kind === 'line' && row.result !== undefined && !row.result.isError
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
  classic = false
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
  classic?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [showPassedRows, setShowPassedRows] = useState(false)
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

  const { visibleRows, collapsedPassedCount } = useMemo(() => {
    if (!classic || showPassedRows || revealedDiff) {
      return { visibleRows: rows, collapsedPassedCount: 0 }
    }
    const failedRows = rows.filter(isFailedLineRow)
    const passedRows = rows.filter(isPassedLineRow)
    if (failedRows.length === 0 || passedRows.length < MIN_PASSED_ROWS_TO_COLLAPSE) {
      return { visibleRows: rows, collapsedPassedCount: 0 }
    }
    const otherRows = rows.filter((row) => !isFailedLineRow(row) && !isPassedLineRow(row))
    return {
      visibleRows: [...failedRows, ...otherRows],
      collapsedPassedCount: passedRows.length
    }
  }, [classic, revealedDiff, rows, showPassedRows])
  const groupedRows = useMemo(() => mergeSettledThoughts(visibleRows), [visibleRows])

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
      <NativeChatToolRunMembers
        rows={groupedRows}
        renderRow={renderRow}
        measurementKey={disclosureId}
        revealRowKey={revealedDiff ? `edit:${revealedDiff.editKey}` : undefined}
        classic={classic}
      />
      {collapsedPassedCount > 0 ? (
        <button
          type="button"
          onClick={() => setShowPassedRows(true)}
          data-native-chat-tool-run-expand-passed=""
          className="ml-5 mt-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-chat-foreground-faint transition-colors hover:bg-accent/25 hover:text-chat-foreground"
        >
          <ChevronRight className="size-3 shrink-0" aria-hidden />
          <span>
            {t('components.native-chat.tool.expandPassed', 'Show {{count}} passed steps', {
              count: collapsedPassedCount
            })}
          </span>
        </button>
      ) : null}
    </>
  )
}

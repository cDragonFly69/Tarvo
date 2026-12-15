import { agentJournalToolCallLifecycle } from '../../../../../../shared/agent-session/journal/agent-journal-tool-call-lifecycle'
import { isToolCallBlock } from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatToolRunRow } from './native-chat-tool-run-rows'

function rowIsRunning(row: NativeChatToolRunRow): boolean {
  if (row.kind === 'line') {
    if (!isToolCallBlock(row.block) || row.result !== undefined) {
      return false
    }
    return agentJournalToolCallLifecycle(row.block) === 'running' || row.block.state == null
  }
  if (row.kind === 'edit') {
    return row.call !== undefined && agentJournalToolCallLifecycle(row.call) === 'running'
  }
  return false
}

/** The newest actually running call row among the full run rows, independent of passed-row folding. */
export function activeNativeChatToolRunRowKey(
  rows: readonly NativeChatToolRunRow[],
  live: boolean
): string | undefined {
  if (!live) {
    return undefined
  }
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]
    if (row && rowIsRunning(row)) {
      return row.key
    }
  }
  return undefined
}

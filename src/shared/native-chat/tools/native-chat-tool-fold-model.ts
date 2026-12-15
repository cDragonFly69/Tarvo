import type { AgentJournalPosition } from '../../agent-session/journal/agent-session-journal-types'
import type { NativeChatBlock, NativeChatMessage } from '../native-chat-types'
import type { NativeChatChunkTree } from './native-chat-chunk-tree'
import type { IncrementalToolCallPairing } from './native-chat-tool-fold-pairing'
import type { NativeChatToolFoldKind } from './native-chat-tool-fold'

export type ToolFoldContribution = {
  source: NativeChatMessage
  blocks: readonly NativeChatBlock[]
  insertAt: number
  sourceRow?: number
  pairingMark: number
}

export type ToolFoldRow = {
  outputIndex: number
  folded: boolean
  plainFiltered: boolean
  source: NativeChatMessage
  head: NativeChatMessage | undefined
  tree: NativeChatChunkTree<NativeChatBlock> | undefined
  contributions: ToolFoldContribution[] | undefined
  foldedJournalPosition: AgentJournalPosition | undefined
  pairing: IncrementalToolCallPairing | null
  message: NativeChatMessage
}

export type ToolFoldSourceLocation = {
  row: ToolFoldRow
  contributionIndex: number | null
  kind: NativeChatToolFoldKind
}

export function sameJournalPosition(
  left: AgentJournalPosition | undefined,
  right: AgentJournalPosition | undefined
): boolean {
  if (left === right) {
    return true
  }
  return (
    left !== undefined &&
    right !== undefined &&
    left.sequence === right.sequence &&
    left.index === right.index
  )
}

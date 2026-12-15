import {
  isToolResultBlock,
  type NativeChatBlock,
  type NativeChatMessage
} from '../native-chat-types'
import {
  appendBlockChunk,
  blockChunkLength,
  blockOffsetBeforeChunk,
  flattenBlockChunks,
  replaceBlockChunk
} from './native-chat-block-chunk-tree'
import type { ToolFoldContribution, ToolFoldRow } from './native-chat-tool-fold-model'
import { sameJournalPosition } from './native-chat-tool-fold-model'
import { IncrementalToolCallPairing } from './native-chat-tool-fold-pairing'
import type { NativeChatToolFoldKind } from './native-chat-tool-fold'

export function createFoldedMessage(
  head: NativeChatMessage,
  tree: Parameters<typeof flattenBlockChunks>[0],
  foldedPosition: ToolFoldRow['foldedJournalPosition']
): NativeChatMessage {
  const message: NativeChatMessage = { ...head }
  let blocks: NativeChatBlock[] | undefined
  Object.defineProperty(message, 'blocks', {
    enumerable: true,
    configurable: true,
    get: () => (blocks ??= flattenBlockChunks(tree))
  })
  if (foldedPosition !== undefined) {
    message.foldedJournalPosition = foldedPosition
  }
  return message
}

export function pairingForPlain(message: NativeChatMessage): IncrementalToolCallPairing | null {
  if (message.unpairedToolResults) {
    return null
  }
  let hasResult = false
  for (const block of message.blocks) {
    if (block.type === 'tool-result') {
      hasResult = true
      break
    }
  }
  if (!hasResult) {
    return null
  }
  const pairing = new IncrementalToolCallPairing()
  pairing.pushBlocks(message.blocks, 0)
  return pairing
}

function samePairingShape(
  left: readonly NativeChatBlock[],
  right: readonly NativeChatBlock[]
): boolean {
  if (left.length !== right.length) {
    return false
  }
  for (let index = 0; index < left.length; index += 1) {
    const oldBlock = left[index]!
    const newBlock = right[index]!
    if (oldBlock.type === 'tool-call' || newBlock.type === 'tool-call') {
      if (oldBlock.type !== 'tool-call' || newBlock.type !== 'tool-call') {
        return false
      }
      if (oldBlock.callId !== newBlock.callId) {
        return false
      }
      continue
    }
    if (oldBlock.type === 'tool-result' || newBlock.type === 'tool-result') {
      if (oldBlock.type !== 'tool-result' || newBlock.type !== 'tool-result') {
        return false
      }
      if (oldBlock.callId !== newBlock.callId) {
        return false
      }
    }
  }
  return true
}

export function foldRowInPlace(row: ToolFoldRow): NativeChatMessage {
  const head = row.source
  const pairing = new IncrementalToolCallPairing()
  pairing.pushBlocks(head.blocks, 0)
  const tree = appendBlockChunk(null, head.blocks)
  const foldedPosition = head.foldedJournalPosition
  row.folded = true
  row.head = head
  row.tree = tree
  row.contributions = [
    {
      source: head,
      blocks: head.blocks,
      insertAt: row.outputIndex + 1,
      sourceRow: row.outputIndex,
      pairingMark: 0
    }
  ]
  row.foldedJournalPosition = foldedPosition
  row.pairing = pairing
  row.message = createFoldedMessage(head, tree, foldedPosition)
  return head
}

export function appendContributionToRow(
  row: ToolFoldRow,
  source: NativeChatMessage,
  blocks: readonly NativeChatBlock[],
  insertAt: number,
  sourceRow: number | undefined
): number {
  if (!row.folded) {
    foldRowInPlace(row)
  }
  const contributions = row.contributions!
  const start = blockChunkLength(row.tree!)
  const pairingMark = row.pairing!.mark()
  const contribution: ToolFoldContribution = {
    source,
    blocks,
    insertAt,
    ...(sourceRow === undefined ? {} : { sourceRow }),
    pairingMark
  }
  contributions.push(contribution)
  row.tree = appendBlockChunk(row.tree!, blocks)
  row.pairing!.pushBlocks(blocks, start)
  if (source.journalPosition) {
    row.foldedJournalPosition = source.journalPosition
  }
  row.message = createFoldedMessage(row.head!, row.tree, row.foldedJournalPosition)
  return contributions.length - 1
}

function recomputeFoldedPosition(row: ToolFoldRow): void {
  let position = row.head?.foldedJournalPosition
  for (let index = 1; index < row.contributions!.length; index += 1) {
    const next = row.contributions![index]!.source.journalPosition
    if (next) {
      position = next
    }
  }
  row.foldedJournalPosition = position
}

function contributionStartAfterReplace(
  contributions: readonly ToolFoldContribution[],
  index: number,
  offset: number,
  pairing: IncrementalToolCallPairing
): void {
  let start = offset
  for (let next = index + 1; next < contributions.length; next += 1) {
    const contribution = contributions[next]!
    contribution.pairingMark = pairing.mark()
    pairing.pushBlocks(contribution.blocks, start)
    start += contribution.blocks.length
  }
}

export function replaceRowContribution(
  row: ToolFoldRow,
  index: number,
  kind: NativeChatToolFoldKind,
  newMessage: NativeChatMessage
): void {
  const contributions = row.contributions!
  const contribution = contributions[index]!
  const oldBlocks = contribution.blocks
  const oldSource = contribution.source
  const newBlocks =
    index === 0
      ? newMessage.blocks
      : kind === 'sidecar'
        ? newMessage.blocks.filter(isToolResultBlock)
        : newMessage.blocks
  if (index === 0) {
    row.head = newMessage
    row.source = newMessage
  }
  contribution.source = newMessage
  contribution.blocks = newBlocks
  if (samePairingShape(oldBlocks, newBlocks)) {
    row.tree = replaceBlockChunk(row.tree!, index, newBlocks)
    const contributionChanged =
      index > 0 && !sameJournalPosition(oldSource.journalPosition, newMessage.journalPosition)
    const baseChanged =
      index === 0 &&
      !sameJournalPosition(oldSource.foldedJournalPosition, newMessage.foldedJournalPosition)
    if (contributionChanged || baseChanged) {
      recomputeFoldedPosition(row)
    }
  } else {
    const offset = blockOffsetBeforeChunk(row.tree!, index)
    const pairing = row.pairing!
    pairing.rollback(contribution.pairingMark)
    row.tree = replaceBlockChunk(row.tree!, index, newBlocks)
    contribution.pairingMark = pairing.mark()
    pairing.pushBlocks(newBlocks, offset)
    contributionStartAfterReplace(contributions, index, offset + newBlocks.length, pairing)
    recomputeFoldedPosition(row)
  }
  row.message = createFoldedMessage(row.head!, row.tree!, row.foldedJournalPosition)
}

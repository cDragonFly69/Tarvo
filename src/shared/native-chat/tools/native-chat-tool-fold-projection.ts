import type { NativeChatBlock, NativeChatMessage } from '../native-chat-types'
import { orphanRowId, type NativeChatOrphanOrigin } from './native-chat-folded-tool-results'
import type { ToolFoldContribution, ToolFoldRow } from './native-chat-tool-fold-model'

export type ToolFoldProjection = {
  rows: NativeChatMessage[]
  orphans: NativeChatOrphanOrigin[]
}

function unpairedOf(row: ToolFoldRow): ReadonlySet<number> | null {
  if (row.message.unpairedToolResults) {
    return null
  }
  const unpaired = row.pairing?.unpaired
  return unpaired && unpaired.size > 0 ? unpaired : null
}

function contributionsOf(row: ToolFoldRow, rowIndex: number): readonly ToolFoldContribution[] {
  if (row.folded && row.contributions) {
    return row.contributions
  }
  return [
    {
      source: row.message,
      blocks: row.message.blocks,
      insertAt: rowIndex + 1,
      sourceRow: rowIndex,
      pairingMark: 0
    }
  ]
}

/** Projects folded rows like FoldedToolResultSources, skipping rows whose pairing has no unpaired result. */
export function projectToolFoldRows(
  rows: readonly ToolFoldRow[],
  sourceIds: Iterable<string>,
  reserved?: ReadonlySet<string>
): ToolFoldProjection {
  let hasUnpaired = false
  for (const row of rows) {
    if (unpairedOf(row)) {
      hasUnpaired = true
      continue
    }
  }
  if (!hasUnpaired) {
    return { rows: rows.map((row) => row.message), orphans: [] }
  }
  const removed = new Set<number>()
  const filteredRows = new Map<number, NativeChatMessage>()
  for (const [index, row] of rows.entries()) {
    const unpaired = unpairedOf(row)
    if (!unpaired) {
      continue
    }
    const blocks = row.message.blocks.filter((_block, blockIndex) => !unpaired.has(blockIndex))
    if (blocks.length === 0) {
      removed.add(index)
    } else {
      filteredRows.set(index, { ...row.message, blocks })
    }
  }
  const allocatedIds = new Set(sourceIds)
  const occurrences = new Map<string, number>()
  const orphansByInsert = new Map<number, NativeChatMessage[]>()
  const origins: NativeChatOrphanOrigin[] = []
  for (const [rowIndex, row] of rows.entries()) {
    const unpaired = unpairedOf(row)
    if (!unpaired) {
      continue
    }
    const sorted = Array.from(unpaired).sort((left, right) => left - right)
    let pointer = 0
    let start = 0
    for (const contribution of contributionsOf(row, rowIndex)) {
      const end = start + contribution.blocks.length
      while (pointer < sorted.length && sorted[pointer]! < start) {
        pointer += 1
      }
      const orphanBlocks: NativeChatBlock[] = []
      while (pointer < sorted.length && sorted[pointer]! < end) {
        const block = contribution.blocks[sorted[pointer]! - start]
        if (block?.type === 'tool-result' && block.callId !== undefined) {
          orphanBlocks.push(block)
        }
        pointer += 1
      }
      if (orphanBlocks.length === 0) {
        start = end
        continue
      }
      const sourceStillDraws =
        contribution.sourceRow !== undefined && !removed.has(contribution.sourceRow)
      const id = sourceStillDraws
        ? orphanRowId(contribution.source.id, allocatedIds, occurrences, reserved)
        : contribution.source.id
      allocatedIds.add(id)
      const orphan: NativeChatMessage = {
        ...contribution.source,
        id,
        role: 'tool',
        blocks: orphanBlocks,
        unpairedToolResults: true
      }
      if (sourceStillDraws) {
        origins.push({ row: orphan, sourceId: contribution.source.id })
      }
      const at = contribution.insertAt
      const bucket = orphansByInsert.get(at)
      if (bucket) {
        bucket.push(orphan)
      } else {
        orphansByInsert.set(at, [orphan])
      }
      start = end
    }
  }
  const projected: NativeChatMessage[] = []
  for (let index = 0; index <= rows.length; index += 1) {
    const orphans = orphansByInsert.get(index)
    if (orphans) {
      projected.push(...orphans)
    }
    if (index === rows.length) {
      break
    }
    if (removed.has(index)) {
      continue
    }
    projected.push(filteredRows.get(index) ?? rows[index]!.message)
  }
  return { rows: projected, orphans: origins }
}

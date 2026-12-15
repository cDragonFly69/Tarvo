import {
  isToolResultBlock,
  type NativeChatBlock,
  type NativeChatMessage
} from '../native-chat-types'
import type { ToolFoldProjection } from './native-chat-tool-fold-projection'
import { projectToolFoldRows } from './native-chat-tool-fold-projection'
import type { ToolFoldRow, ToolFoldSourceLocation } from './native-chat-tool-fold-model'
import type { NativeChatToolFoldKind } from './native-chat-tool-fold'
import {
  appendSourceVersion,
  createSourceVersion,
  materializeSourceVersion,
  replaceSourceVersion,
  resetSourceVersion,
  type NativeToolFoldSourceVersion
} from './native-chat-tool-fold-sources'
import {
  appendContributionToRow,
  pairingForPlain,
  replaceRowContribution
} from './native-chat-tool-fold-row-ops'

export type IncrementalToolFoldOptions = {
  kindOf: (message: NativeChatMessage) => NativeChatToolFoldKind
  allocatedIds?: ReadonlySet<string>
}

/** Incremental state behind foldToolMessages and folding units: appends and status revisions touch only deltas. */
export class IncrementalToolFold {
  private readonly messages: NativeChatMessage[] = []
  private sourceVersion: NativeToolFoldSourceVersion = createSourceVersion()
  private readonly indexBySource = new Map<NativeChatMessage, number>()
  private readonly sourceIdCounts = new Map<string, number>()
  private readonly locations = new Map<NativeChatMessage, ToolFoldSourceLocation[]>()
  private rows: ToolFoldRow[] = []
  private activeRow: ToolFoldRow | null = null
  private cachedProjection: ToolFoldProjection | null = null
  private readonly kindOf: (message: NativeChatMessage) => NativeChatToolFoldKind
  private readonly reserved: ReadonlySet<string> | undefined

  constructor(options: IncrementalToolFoldOptions) {
    this.kindOf = options.kindOf
    this.reserved = options.allocatedIds
  }

  get sources(): readonly NativeChatMessage[] {
    return materializeSourceVersion(this.sourceVersion)
  }

  get firstSource(): NativeChatMessage | undefined {
    return this.messages[0]
  }

  /** Captures the current version; later mutations keep this snapshot immutable for old unit handles. */
  snapshotSources(): () => readonly NativeChatMessage[] {
    const version = this.sourceVersion
    return () => materializeSourceVersion(version)
  }

  append(message: NativeChatMessage, kind = this.kindOf(message)): void {
    this.messages.push(message)
    this.sourceVersion = appendSourceVersion(this.sourceVersion, message)
    this.indexBySource.set(message, this.messages.length - 1)
    this.adjustIdCount(message.id, 1)
    this.cachedProjection = null
    this.appendRow(message, kind)
  }

  appendMany(messages: readonly NativeChatMessage[]): void {
    for (const message of messages) {
      this.append(message)
    }
  }

  /** Replaces one source in place; returns false when the caller must rebuild the fold. */
  replace(
    oldMessage: NativeChatMessage,
    newMessage: NativeChatMessage,
    kind = this.kindOf(newMessage)
  ): boolean {
    const index = this.indexBySource.get(oldMessage)
    const locations = this.locations.get(oldMessage)
    if (index === undefined || !locations || locations.length === 0) {
      return false
    }
    if (oldMessage === newMessage) {
      return true
    }
    if (
      oldMessage.role !== newMessage.role ||
      locations.some((location) => location.kind !== kind)
    ) {
      return false
    }
    this.messages[index] = newMessage
    this.sourceVersion = replaceSourceVersion(this.sourceVersion, index, newMessage)
    this.indexBySource.delete(oldMessage)
    this.indexBySource.set(newMessage, index)
    this.adjustIdCount(oldMessage.id, -1)
    this.adjustIdCount(newMessage.id, 1)
    this.locations.delete(oldMessage)
    const nextLocations: ToolFoldSourceLocation[] = []
    for (const location of locations) {
      if (location.contributionIndex === null) {
        const row = location.row
        row.source = newMessage
        row.message = row.plainFiltered
          ? {
              ...newMessage,
              blocks: newMessage.blocks.filter((block) => !isToolResultBlock(block))
            }
          : newMessage
        row.pairing = pairingForPlain(row.message)
      } else {
        replaceRowContribution(location.row, location.contributionIndex, kind, newMessage)
      }
      nextLocations.push({ ...location })
    }
    this.locations.set(newMessage, nextLocations)
    this.cachedProjection = null
    return true
  }

  reset(): void {
    this.messages.length = 0
    this.sourceVersion = resetSourceVersion()
    this.indexBySource.clear()
    this.sourceIdCounts.clear()
    this.locations.clear()
    this.rows = []
    this.activeRow = null
    this.cachedProjection = null
  }

  projection(): ToolFoldProjection {
    this.cachedProjection ??= projectToolFoldRows(
      this.rows,
      this.sourceIdCounts.keys(),
      this.reserved
    )
    return this.cachedProjection
  }

  private adjustIdCount(id: string, delta: number): void {
    const next = (this.sourceIdCounts.get(id) ?? 0) + delta
    if (next <= 0) {
      this.sourceIdCounts.delete(id)
    } else {
      this.sourceIdCounts.set(id, next)
    }
  }

  private addLocation(
    source: NativeChatMessage,
    row: ToolFoldRow,
    contributionIndex: number | null,
    kind: NativeChatToolFoldKind
  ): void {
    const location: ToolFoldSourceLocation = { row, contributionIndex, kind }
    const current = this.locations.get(source)
    if (current) {
      current.push(location)
    } else {
      this.locations.set(source, [location])
    }
  }

  private activeIsAssistant(): boolean {
    const row = this.activeRow
    if (!row) {
      return false
    }
    return (row.folded ? row.head?.role : row.source.role) === 'assistant'
  }

  private pushPlainRow(
    source: NativeChatMessage,
    kind: NativeChatToolFoldKind,
    filtered: boolean
  ): ToolFoldRow {
    const message = filtered
      ? { ...source, blocks: source.blocks.filter((block) => !isToolResultBlock(block)) }
      : source
    const row: ToolFoldRow = {
      outputIndex: this.rows.length,
      folded: false,
      plainFiltered: filtered,
      source,
      head: undefined,
      tree: undefined,
      contributions: undefined,
      foldedJournalPosition: undefined,
      pairing: pairingForPlain(message),
      message
    }
    this.rows.push(row)
    this.addLocation(source, row, null, kind)
    return row
  }

  private appendRow(message: NativeChatMessage, kind: NativeChatToolFoldKind): void {
    if (kind === 'orphan') {
      this.pushPlainRow(message, kind, false)
      this.activeRow = null
      return
    }
    if (kind === 'sidecar' && this.activeRow && this.activeIsAssistant()) {
      const insertAt = this.rows.length
      this.appendContribution(
        this.activeRow,
        message,
        message.blocks.filter(isToolResultBlock),
        insertAt,
        insertAt,
        kind
      )
      this.pushPlainRow(message, kind, true)
      return
    }
    if (kind === 'tool' && this.activeRow && this.activeIsAssistant()) {
      this.appendContribution(
        this.activeRow,
        message,
        message.blocks,
        this.rows.length,
        undefined,
        kind
      )
      return
    }
    const row = this.pushPlainRow(message, kind, false)
    if (message.role === 'assistant') {
      this.activeRow = row
    } else if (kind !== 'pass') {
      this.activeRow = null
    }
  }

  private appendContribution(
    row: ToolFoldRow,
    source: NativeChatMessage,
    blocks: readonly NativeChatBlock[],
    insertAt: number,
    sourceRow: number | undefined,
    kind: NativeChatToolFoldKind
  ): void {
    const wasFolded = row.folded
    const index = appendContributionToRow(row, source, blocks, insertAt, sourceRow)
    if (!wasFolded) {
      const head = row.head!
      const locations = this.locations.get(head)
      if (locations) {
        for (const location of locations) {
          if (location.row === row && location.contributionIndex === null) {
            location.contributionIndex = 0
          }
        }
      }
    }
    this.addLocation(source, row, index, kind)
  }
}

import type { NativeChatMessage } from '../../native-chat-types'
import {
  nativeChatToolFoldKind,
  type NativeChatToolFoldKind
} from '../../tools/native-chat-tool-fold'
import { IncrementalToolFold } from '../../tools/native-chat-tool-fold-incremental'
import {
  orphanRowId,
  type NativeChatOrphanOrigin
} from '../../tools/native-chat-folded-tool-results'

/** An assistant row with the tool rows it absorbs, or one standalone row; each surface finishes its own rows. */
export type NativeChatFoldUnit = {
  sources: readonly NativeChatMessage[]
  rows: NativeChatMessage[]
  orphans: readonly NativeChatOrphanOrigin[]
  /** Internal state linear-owned by builders; the snapshot fields above stay immutable for old handles. */
  fold?: IncrementalToolFold
}

export type NativeChatFoldUnitFinish = (rows: NativeChatMessage[]) => NativeChatMessage[]

export function groupNativeChatFoldUnitMembers(
  grouped: readonly NativeChatMessage[],
  kinds: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>
): NativeChatMessage[][] {
  const members: NativeChatMessage[][] = []
  let active = false
  for (const source of grouped) {
    const kind = kinds.get(source)!
    if (active && (kind === 'tool' || kind === 'sidecar' || kind === 'pass')) {
      members.at(-1)!.push(source)
    } else {
      members.push([source])
      active = source.role === 'assistant' && kind !== 'orphan'
    }
  }
  return members
}

/** Whether a folded unit can absorb this next member without rescanning earlier sources. */
export function nativeChatFoldUnitAccepts(
  unit: NativeChatFoldUnit,
  kind: NativeChatToolFoldKind,
  kinds: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>
): boolean {
  if (kind !== 'tool' && kind !== 'sidecar' && kind !== 'pass') {
    return false
  }
  const head = unit.fold?.firstSource ?? unit.sources[0]
  return (
    head !== undefined &&
    head.role === 'assistant' &&
    (kinds.get(head) ?? nativeChatToolFoldKind(head)) !== 'orphan'
  )
}

function kindResolvers(
  kinds?: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>
): (message: NativeChatMessage) => NativeChatToolFoldKind {
  return (message) => kinds?.get(message) ?? nativeChatToolFoldKind(message)
}

function finishFoldUnit(
  fold: IncrementalToolFold,
  finish: NativeChatFoldUnitFinish
): NativeChatFoldUnit {
  const projection = fold.projection()
  const snapshotSources = fold.snapshotSources()
  return {
    get sources(): readonly NativeChatMessage[] {
      return snapshotSources()
    },
    rows: finish(projection.rows),
    orphans: projection.orphans,
    fold
  }
}

function sameSources(
  left: readonly NativeChatMessage[],
  right: readonly NativeChatMessage[]
): boolean {
  return left.length === right.length && left.every((source, index) => source === right[index])
}

function onlyChangedSource(
  before: readonly NativeChatMessage[],
  sources: readonly NativeChatMessage[]
): number | null {
  if (before.length !== sources.length) {
    return null
  }
  let changed: number | null = null
  for (let index = 0; index < sources.length; index += 1) {
    if (sources[index] !== before[index]) {
      if (changed !== null) {
        return null
      }
      changed = index
    }
  }
  return changed
}

export function buildNativeChatFoldUnit(
  sources: readonly NativeChatMessage[],
  ids: ReadonlySet<string>,
  kinds: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>,
  before: NativeChatFoldUnit | undefined,
  finish: NativeChatFoldUnitFinish
): NativeChatFoldUnit {
  if (before && sameSources(before.sources, sources)) {
    return before
  }
  if (before?.fold) {
    const fold = before.fold
    const changed = onlyChangedSource(before.sources, sources)
    if (
      changed !== null &&
      fold.replace(
        before.sources[changed]!,
        sources[changed]!,
        kinds.get(sources[changed]!) ?? nativeChatToolFoldKind(sources[changed]!)
      )
    ) {
      return finishFoldUnit(fold, finish)
    }
    if (sources.length > before.sources.length) {
      let prefix = true
      for (let index = 0; index < before.sources.length; index += 1) {
        if (sources[index] !== before.sources[index]) {
          prefix = false
          break
        }
      }
      if (prefix) {
        for (let index = before.sources.length; index < sources.length; index += 1) {
          const source = sources[index]!
          fold.append(source, kinds.get(source) ?? nativeChatToolFoldKind(source))
        }
        return finishFoldUnit(fold, finish)
      }
    }
  }
  // A detached result moves blocks out of its run and can drop an emptied head, so those units re-fold.
  const fold = new IncrementalToolFold({ kindOf: kindResolvers(kinds), allocatedIds: ids })
  fold.appendMany(sources)
  return finishFoldUnit(fold, finish)
}

/** Appends members known to join `before`; only the added messages are folded. */
export function appendNativeChatFoldUnit(
  before: NativeChatFoldUnit,
  added: readonly NativeChatMessage[],
  kinds: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>,
  finish: NativeChatFoldUnitFinish
): NativeChatFoldUnit {
  if (!before.fold) {
    return buildNativeChatFoldUnit(
      [...before.sources, ...added],
      new Set(before.sources.map((source) => source.id)),
      kinds,
      undefined,
      finish
    )
  }
  const fold = before.fold
  for (const source of added) {
    fold.append(source, kinds.get(source) ?? nativeChatToolFoldKind(source))
  }
  return finishFoldUnit(fold, finish)
}

/** Replaces revised sources in place without walking the unit's other members. */
export function replaceNativeChatFoldUnitMessages(
  before: NativeChatFoldUnit,
  swaps: ReadonlyMap<NativeChatMessage, NativeChatMessage>,
  ids: ReadonlySet<string>,
  kinds: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>,
  finish: NativeChatFoldUnitFinish
): NativeChatFoldUnit {
  if (!before.fold) {
    return buildNativeChatFoldUnit(
      before.sources.map((source) => swaps.get(source) ?? source),
      ids,
      kinds,
      undefined,
      finish
    )
  }
  const fold = before.fold
  for (const [prior, next] of swaps) {
    const kind = kinds.get(next) ?? nativeChatToolFoldKind(next)
    if (!fold.replace(prior, next, kind)) {
      return buildNativeChatFoldUnit(
        before.sources.map((source) => swaps.get(source) ?? source),
        ids,
        kinds,
        undefined,
        finish
      )
    }
  }
  return finishFoldUnit(fold, finish)
}

export function buildNativeChatFoldUnits(
  grouped: readonly NativeChatMessage[],
  kinds: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>,
  previous: ReadonlyMap<string, NativeChatFoldUnit>,
  finish: NativeChatFoldUnitFinish,
  ids: ReadonlySet<string> = new Set(grouped.map((row) => row.id))
): NativeChatFoldUnit[] {
  const units = groupNativeChatFoldUnitMembers(grouped, kinds).map((sources) =>
    buildNativeChatFoldUnit(sources, ids, kinds, previous.get(sources[0]!.id), finish)
  )
  if (units.every((unit) => unit.orphans.length === 0)) {
    return units
  }
  const allocated = new Set(ids)
  const occurrences = new Map<string, number>()
  return units.map((unit) => {
    if (unit.orphans.length === 0) {
      return unit
    }
    const renamed = new Map<NativeChatMessage, NativeChatMessage>()
    const orphans = unit.orphans.map((origin) => {
      const id = orphanRowId(origin.sourceId, allocated, occurrences)
      allocated.add(id)
      if (id === origin.row.id) {
        return origin
      }
      const row = { ...origin.row, id }
      renamed.set(origin.row, row)
      return { ...origin, row }
    })
    return renamed.size === 0
      ? unit
      : {
          ...unit,
          orphans,
          rows: unit.rows.map((row) => renamed.get(row) ?? row)
        }
  })
}

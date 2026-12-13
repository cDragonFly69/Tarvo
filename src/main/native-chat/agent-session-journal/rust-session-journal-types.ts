import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { AgentJournalCursor } from '../../../shared/agent-session/journal/agent-session-journal-identity'
import type { JournalDamage } from './replay/journal-open'

export type RustSessionJournalOptions = {
  databasePath: string
  executable?: string
  spawnProcess?: PipedProcessSpawner
}

export type RustJournalEpochVerification = {
  exists: boolean
  epoch: string | null
  contextEpoch: string | null
  contextBoundary: number
  lastSequence: number
  oldestSequence: number
  rowCount: number
  newer: { sequence: number } | null
  damage: JournalDamage | null
}

export type RustJournalContextReadSince =
  | {
      ok: true
      rows: Record<string, unknown>[]
      through: number
      cursor: AgentJournalCursor
    }
  | {
      ok: false
      reset: string
    }

export type RustJournalRowInsertInput = {
  epoch: string
  seq: number
  ts: number
  savedAt?: number
  rowJson: string
}

export type RustJournalReplaceEpochResult = {
  previousEpoch: string | null
  epoch: string
  rowsInserted: number
  bytesWritten: number
  previousRowsDeleted: number
}

export type RustJournalDomainRetiredResult = {
  kind: 'domain-retired'
  deleted: number
  more: boolean
}

export type RustJournalPageReclaimResult = {
  kind: 'page-reclaim'
  more: boolean
}

export type RustJournalCompactionStateResult = {
  kind: 'compaction-state'
  completedAt: number | null
}

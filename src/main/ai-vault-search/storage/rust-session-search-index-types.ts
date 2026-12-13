import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'

export type RustSessionSearchIndexOptions = {
  databasePath: string
  commitChars?: number
  executable?: string
  spawnProcess?: PipedProcessSpawner
}

export type RustWriteCommitOutcome = {
  accepted: boolean
  messagesDelta: number
  orphanedSessionRowId: number | null
  generation: number
}

export type RustCompactionResult = {
  steps: number
  resumed: boolean
  completed: boolean
  reclaimedPages: number
}

export type RustRetentionDeleteResult = {
  expiredFilesRemoved: number
  orphanedMessagesDeleted: number
  generation: number
}

export type RustToolPurgeResult = {
  deletedRows: number
  scannedThrough: number
  compacted: boolean
  generation: number
}

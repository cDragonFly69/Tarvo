import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'

export type AgentSessionDomainResidentProjectionOptions = {
  databasePath: string
  executable?: string
  spawnProcess?: PipedProcessSpawner
  limit?: number
  maxPages?: number
  requestTimeoutMs?: number
  closeTimeoutMs?: number
}

export type AgentSessionDomainResidentProjectionStats = {
  fullSyncs: number
  incrementalRefreshes: number
  changeRequests: number
  rowCount: number
  cursor: string | null
  transientFailure: string | null
}

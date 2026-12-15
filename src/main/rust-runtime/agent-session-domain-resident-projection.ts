import { existsSync } from 'node:fs'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import {
  AgentSessionDomainRustSession,
  AgentSessionDomainRustUnavailableError
} from './rust-agent-session-domain-client'
import {
  MAX_SYNC_PAGES,
  EMPTY_CHANGES_CURSOR,
  readDatabaseFileIdentity,
  isCursorRegression,
  isInvalidChangesCursorError,
  toError
} from './agent-session-domain-projection-cursor'
import {
  AGENT_SESSION_DOMAIN_LIST_MAX_LIMIT,
  type AgentSessionDomainListRow,
  type AgentSessionDomainListSuccess
} from '../runtime/agent-session/records/agent-session-domain-list-projection'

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
}

/** Shared resident NDJSON process that pages once, then refreshes only through the changes cursor. */
export class AgentSessionDomainResidentProjection {
  private readonly databasePath: string
  private readonly limit: number
  private readonly maxPages: number
  private readonly sessionOptions: ConstructorParameters<typeof AgentSessionDomainRustSession>[0]
  private session: AgentSessionDomainRustSession | undefined
  private fileIdentity: string | null
  private cursor: string | undefined
  private readonly rowsById = new Map<string, AgentSessionDomainListRow>()
  private rowsSnapshot: readonly AgentSessionDomainListRow[] | null = null
  private queue: Promise<void> = Promise.resolve()
  private closed = false
  private lastFailure: Error | null = null
  private fullSyncs = 0
  private incrementalRefreshes = 0
  private changeRequests = 0

  constructor(options: AgentSessionDomainResidentProjectionOptions) {
    this.databasePath = options.databasePath
    this.limit = Math.max(
      1,
      Math.min(
        AGENT_SESSION_DOMAIN_LIST_MAX_LIMIT,
        options.limit ?? AGENT_SESSION_DOMAIN_LIST_MAX_LIMIT
      )
    )
    this.maxPages = Math.max(1, Math.min(MAX_SYNC_PAGES, options.maxPages ?? MAX_SYNC_PAGES))
    this.sessionOptions = {
      databasePath: options.databasePath,
      ...(options.executable !== undefined ? { executable: options.executable } : {}),
      ...(options.spawnProcess !== undefined ? { spawnProcess: options.spawnProcess } : {}),
      ...(options.requestTimeoutMs !== undefined
        ? { requestTimeoutMs: options.requestTimeoutMs }
        : {}),
      ...(options.closeTimeoutMs !== undefined ? { closeTimeoutMs: options.closeTimeoutMs } : {})
    }
    this.session = new AgentSessionDomainRustSession(this.sessionOptions)
    this.fileIdentity = readDatabaseFileIdentity(options.databasePath)
  }

  /** Synchronous cached rows for status snapshots; failures surface instead of silently degrading. */
  rows(): readonly AgentSessionDomainListRow[] | null {
    if (this.lastFailure) {
      throw this.lastFailure
    }
    return this.rowsSnapshot
  }

  refresh(): Promise<readonly AgentSessionDomainListRow[] | null> {
    if (this.closed) {
      return Promise.reject(new Error('agent-session-domain resident projection is closed'))
    }
    const run = this.queue.then(async () => {
      try {
        const rows = await this.performRefresh()
        this.lastFailure = null
        return rows
      } catch (error) {
        this.lastFailure = toError(error)
        throw error
      }
    })
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  readStats(): AgentSessionDomainResidentProjectionStats {
    return {
      fullSyncs: this.fullSyncs,
      incrementalRefreshes: this.incrementalRefreshes,
      changeRequests: this.changeRequests,
      rowCount: this.rowsById.size,
      cursor: this.cursor ?? null
    }
  }

  async dispose(): Promise<void> {
    if (this.closed) {
      return
    }
    this.closed = true
    await this.queue
    const session = this.session
    this.session = undefined
    await session?.dispose()
  }

  private async performRefresh(): Promise<readonly AgentSessionDomainListRow[] | null> {
    if (this.closed) {
      throw new Error('agent-session-domain resident projection is closed')
    }
    if (!existsSync(this.databasePath)) {
      await this.clearForMissingDatabase()
      return null
    }
    const identity = readDatabaseFileIdentity(this.databasePath)
    if (this.fileIdentity !== null && identity !== null && identity !== this.fileIdentity) {
      this.resetState()
      this.fileIdentity = identity
      await this.replaceSession()
      return await this.fullSync()
    }
    if (this.fileIdentity === null && identity !== null) {
      this.fileIdentity = identity
    }
    if (this.rowsSnapshot === null) {
      return await this.fullSync()
    }
    try {
      return await this.incrementalSync()
    } catch (error) {
      if (!isInvalidChangesCursorError(error)) {
        throw error
      }
      this.resetState()
      return await this.fullSync()
    }
  }

  private async fullSync(attempt = 0): Promise<readonly AgentSessionDomainListRow[]> {
    this.fullSyncs += 1
    this.rowsById.clear()
    let cursor: string | undefined
    let changesCursor: string | undefined
    for (let page = 0; page < this.maxPages; page += 1) {
      const result = await this.requestListPage(cursor)
      if (result.resyncRequired === true) {
        if (attempt >= 1) {
          throw new AgentSessionDomainRustUnavailableError(
            'session projection could not stabilize during full sync'
          )
        }
        return await this.fullSync(attempt + 1)
      }
      this.applyRemoved(result.removedSessionIds)
      this.applySessions(result.sessions)
      if (result.changesCursor !== undefined) {
        if (
          changesCursor !== undefined &&
          isCursorRegression(changesCursor, result.changesCursor)
        ) {
          throw new AgentSessionDomainRustUnavailableError(
            'session projection changes cursor moved backwards'
          )
        }
        changesCursor = result.changesCursor
      }
      if (!result.hasMore) {
        if (result.nextCursor !== null) {
          throw new AgentSessionDomainRustUnavailableError('list pagination ended unexpectedly')
        }
        this.cursor = changesCursor ?? EMPTY_CHANGES_CURSOR
        return this.publishSnapshot()
      }
      if (result.nextCursor === null) {
        throw new AgentSessionDomainRustUnavailableError('list pagination returned no cursor')
      }
      cursor = result.nextCursor
    }
    throw new AgentSessionDomainRustUnavailableError(
      `session projection exceeded ${this.maxPages} pages (${this.rowsById.size} rows retained)`
    )
  }

  private async incrementalSync(): Promise<readonly AgentSessionDomainListRow[]> {
    if (this.cursor === undefined) {
      return await this.fullSync()
    }
    this.incrementalRefreshes += 1
    let cursor = this.cursor
    for (let page = 0; page < this.maxPages; page += 1) {
      const result = await this.requestChanges(cursor)
      if (result.resyncRequired === true) {
        this.resetState()
        return await this.fullSync()
      }
      this.applyRemoved(result.removedSessionIds)
      this.applySessions(result.sessions)
      if (result.nextCursor !== null) {
        if (isCursorRegression(cursor, result.nextCursor)) {
          this.resetState()
          return await this.fullSync()
        }
        cursor = result.nextCursor
      } else if (result.hasMore) {
        throw new AgentSessionDomainRustUnavailableError(
          'changes pagination returned no continuation cursor'
        )
      }
      if (!result.hasMore) {
        this.cursor = cursor
        return this.publishSnapshot()
      }
    }
    throw new AgentSessionDomainRustUnavailableError(
      `session projection exceeded ${this.maxPages} pages (${this.rowsById.size} rows retained)`
    )
  }

  private async requestListPage(cursor?: string): Promise<AgentSessionDomainListSuccess> {
    this.changeRequests += 1
    const session = this.sessionOrCreate()
    return await session.request({
      op: 'list',
      limit: this.limit,
      withRemoved: true,
      ...(cursor !== undefined ? { cursor } : {})
    })
  }

  private async requestChanges(cursor?: string): Promise<AgentSessionDomainListSuccess> {
    this.changeRequests += 1
    const session = this.sessionOrCreate()
    return await session.request({
      op: 'changes',
      limit: this.limit,
      withRemoved: true,
      ...(cursor !== undefined ? { cursor } : {})
    })
  }

  private sessionOrCreate(): AgentSessionDomainRustSession {
    this.session ??= new AgentSessionDomainRustSession(this.sessionOptions)
    return this.session
  }

  private async replaceSession(): Promise<void> {
    const previous = this.session
    this.session = new AgentSessionDomainRustSession(this.sessionOptions)
    await previous?.dispose()
  }

  private async clearForMissingDatabase(): Promise<void> {
    this.resetState()
    this.fileIdentity = null
    const session = this.session
    this.session = undefined
    await session?.dispose()
  }

  private resetState(): void {
    this.rowsById.clear()
    this.rowsSnapshot = null
    this.cursor = undefined
  }

  private applyRemoved(removedSessionIds: readonly string[] | undefined): void {
    if (!removedSessionIds) {
      return
    }
    for (const sessionId of removedSessionIds) {
      this.rowsById.delete(sessionId)
    }
  }

  private applySessions(rows: readonly AgentSessionDomainListRow[]): void {
    for (const row of rows) {
      this.rowsById.set(row.sessionId, row)
    }
  }

  private publishSnapshot(): readonly AgentSessionDomainListRow[] {
    this.rowsSnapshot = [...this.rowsById.values()]
    return this.rowsSnapshot
  }
}

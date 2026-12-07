import { yieldToEventLoop } from '../../shared/concurrency/event-loop-yield'
import Database from '../sqlite/sync-database'
import { openCodeUsageAggregation, type OpenCodeUsageMetric } from './opencode-usage-aggregation'
import { aggregateUsageEventsWithRust } from '../usage/rollups/rust-usage-aggregation'
import {
  createUsageWorktreeResolver,
  type UsageWorktreeResolver
} from '../usage/worktree-attribution/usage-worktree-resolver'
import {
  compareOpenCodeClaimPriority,
  getProcessedDatabaseInfo,
  listOpenCodeDatabases
} from './opencode-database-discovery'
import { parseOpenCodeUsageRow } from './opencode-usage-row-parsing'
import { selectUsageRows } from './opencode-usage-row-queries'
import { retainUsageEvent } from '../usage/reporting/range-query/usage-event-window'
import {
  attributeOpenCodeUsageEvent,
  type OpenCodeUsageWorktreeRef
} from './opencode-usage-worktree-attribution'
import type {
  OpenCodeUsageAttributedEvent,
  OpenCodeUsageDailyAggregate,
  OpenCodeUsagePersistedDatabase,
  OpenCodeUsageSession
} from './types'

const YIELD_EVERY_DATABASES = 2

const { finalizeSessions, mergeSessions, mergeDailyAggregates, sortDailyAggregates } =
  openCodeUsageAggregation

export async function parseOpenCodeUsageDatabase(
  dbPath: string,
  resolveWorktree: UsageWorktreeResolver,
  options: { claimSession?: (sessionId: string) => boolean } = {}
): Promise<OpenCodeUsagePersistedDatabase> {
  const processedDatabase = await getProcessedDatabaseInfo(dbPath)
  const db = new Database(dbPath, { readonly: true, fileMustExist: true })
  try {
    db.pragma('query_only = ON')
    const events: OpenCodeUsageAttributedEvent[] = []
    const claimedBySessionId = new Map<string, boolean>()
    let hasDeferredClaims = false
    for (const row of selectUsageRows(db)) {
      const parsed = parseOpenCodeUsageRow(row)
      if (!parsed) {
        continue
      }
      // Sibling backups duplicate sessions; count each from one owner.
      let owned = claimedBySessionId.get(parsed.sessionId)
      if (owned === undefined) {
        owned = options.claimSession ? options.claimSession(parsed.sessionId) : true
        claimedBySessionId.set(parsed.sessionId, owned)
      }
      if (!owned) {
        hasDeferredClaims = true
        continue
      }
      const attributed = await attributeOpenCodeUsageEvent(parsed, resolveWorktree)
      if (attributed) {
        events.push(attributed)
      }
    }
    const projection = await aggregateUsageEventsWithRust<
      OpenCodeUsageAttributedEvent,
      OpenCodeUsageMetric
    >('opencode', events)
    if (events.some((event) => event.timePrecision === 'session')) {
      const messageEvents: OpenCodeUsageAttributedEvent[] = []
      for (const row of selectUsageRows(db, true)) {
        const parsed = parseOpenCodeUsageRow(row)
        if (!parsed) {
          continue
        }
        let owned = claimedBySessionId.get(parsed.sessionId)
        if (owned === undefined) {
          owned = options.claimSession ? options.claimSession(parsed.sessionId) : true
          claimedBySessionId.set(parsed.sessionId, owned)
        }
        if (!owned) {
          hasDeferredClaims = true
          continue
        }
        const attributed = await attributeOpenCodeUsageEvent(parsed, resolveWorktree)
        if (attributed) {
          messageEvents.push(attributed)
        }
      }
      const messagesProjection = await aggregateUsageEventsWithRust<
        OpenCodeUsageAttributedEvent,
        OpenCodeUsageMetric
      >('opencode', messageEvents)
      const bySession = new Map(
        messagesProjection.sessions.map((session) => [session.sessionId, session])
      )
      const totalSessionIds = new Set(projection.sessions.map((session) => session.sessionId))
      for (const session of projection.sessions) {
        if (!session.hourlyUnavailable) {
          continue
        }
        const messages = bySession.get(session.sessionId)
        session.usageEvents =
          messages?.usageEvents?.filter((event) => retainUsageEvent(event.timestamp)) ?? []
        session.hourlyUnavailable =
          !messages ||
          messages.totalTokens < session.totalTokens ||
          messages.totalInputTokens < session.totalInputTokens ||
          messages.totalCachedInputTokens < session.totalCachedInputTokens ||
          (messages.cacheWriteInputTokens ?? 0) < (session.cacheWriteInputTokens ?? 0) ||
          messages.totalOutputTokens < session.totalOutputTokens ||
          messages.totalReasoningOutputTokens < session.totalReasoningOutputTokens
      }
      // Some generations write messages before committing session totals.
      const additionalEvents = messageEvents.filter(
        (event) => !totalSessionIds.has(event.sessionId)
      )
      const additional = await aggregateUsageEventsWithRust<
        OpenCodeUsageAttributedEvent,
        OpenCodeUsageMetric
      >('opencode', additionalEvents)
      projection.sessions.push(...additional.sessions)
      const dailyByKey = new Map<string, OpenCodeUsageDailyAggregate>()
      openCodeUsageAggregation.mergeDailyAggregates(dailyByKey, projection.dailyAggregates)
      openCodeUsageAggregation.mergeDailyAggregates(dailyByKey, additional.dailyAggregates)
      projection.dailyAggregates = openCodeUsageAggregation.sortDailyAggregates(dailyByKey)
      projection.sessions.sort((left, right) =>
        right.lastTimestamp.localeCompare(left.lastTimestamp)
      )
    }
    return {
      ...processedDatabase,
      ...projection,
      ownedSessionIds: [...claimedBySessionId.entries()]
        .filter(([, owned]) => owned)
        .map(([sessionId]) => sessionId),
      hasDeferredClaims
    }
  } finally {
    db.close()
  }
}

export async function scanOpenCodeUsageDatabases(
  worktrees: OpenCodeUsageWorktreeRef[],
  previousProcessedDatabases: OpenCodeUsagePersistedDatabase[],
  onFilesScanned?: (count: number) => void
): Promise<{
  processedDatabases: OpenCodeUsagePersistedDatabase[]
  sessions: OpenCodeUsageSession[]
  dailyAggregates: OpenCodeUsageDailyAggregate[]
}> {
  const dbPaths = await listOpenCodeDatabases()
  const previousByPath = new Map(
    previousProcessedDatabases.map((database) => [database.path, database])
  )
  // Share per-cwd resolution memoization across databases.
  const resolveWorktree = await createUsageWorktreeResolver(worktrees)

  const currentPaths = new Set(dbPaths)
  // When an owner disappears, only caches with deferred claims can reclaim its sessions.
  const lostOwnerPath = previousProcessedDatabases.some(
    (database) =>
      !currentPaths.has(database.path) &&
      Array.isArray(database.ownedSessionIds) &&
      database.ownedSessionIds.length > 0
  )

  const reusedByPath = new Map<string, OpenCodeUsagePersistedDatabase>()
  const pathsToParse: string[] = []
  for (const dbPath of dbPaths) {
    const databaseInfo = await getProcessedDatabaseInfo(dbPath)
    const previous = previousByPath.get(dbPath)
    const mustReclaimDeferred = lostOwnerPath && previous?.hasDeferredClaims !== false
    const canReuse =
      !mustReclaimDeferred &&
      previous &&
      previous.mtimeMs === databaseInfo.mtimeMs &&
      previous.size === databaseInfo.size &&
      Array.isArray(previous.ownedSessionIds) &&
      typeof previous.hasDeferredClaims === 'boolean' &&
      previous.dailyAggregates.every((row) => typeof row.hasUnpricedUsage === 'boolean')
    if (canReuse) {
      reusedByPath.set(dbPath, previous)
    } else {
      pathsToParse.push(dbPath)
    }
  }

  // A returning live database must reclaim sticky backup ownership; backups owning nothing
  // need no reparse when live data changes.
  const demotedReusePaths: string[] = []
  for (const [dbPath, reused] of reusedByPath) {
    if ((reused.ownedSessionIds?.length ?? 0) === 0) {
      continue
    }
    const higherPriorityParsing = pathsToParse.some(
      (candidate) => compareOpenCodeClaimPriority(candidate, dbPath) < 0
    )
    if (higherPriorityParsing) {
      demotedReusePaths.push(dbPath)
    }
  }
  for (const dbPath of demotedReusePaths) {
    reusedByPath.delete(dbPath)
    pathsToParse.push(dbPath)
  }

  // The live database claims before stale backups; reused caches retain persisted ownership.
  const sessionOwnerById = new Map<string, string>()
  for (const dbPath of [...reusedByPath.keys()].sort(compareOpenCodeClaimPriority)) {
    const previous = reusedByPath.get(dbPath)
    for (const sessionId of previous?.ownedSessionIds ?? []) {
      if (!sessionOwnerById.has(sessionId)) {
        sessionOwnerById.set(sessionId, dbPath)
      }
    }
  }

  const parsedByPath = new Map<string, OpenCodeUsagePersistedDatabase>()
  const orderedPathsToParse = [...pathsToParse].sort(compareOpenCodeClaimPriority)
  for (const [index, dbPath] of orderedPathsToParse.entries()) {
    const processed = await parseOpenCodeUsageDatabase(dbPath, resolveWorktree, {
      claimSession: (sessionId) => {
        const owner = sessionOwnerById.get(sessionId)
        if (owner !== undefined && owner !== dbPath) {
          return false
        }
        sessionOwnerById.set(sessionId, dbPath)
        return true
      }
    })
    parsedByPath.set(dbPath, processed)

    onFilesScanned?.(1)
    if ((index + 1) % YIELD_EVERY_DATABASES === 0) {
      await yieldToEventLoop()
    }
  }

  const processedDatabases: OpenCodeUsagePersistedDatabase[] = []
  const sessionsById = new Map<string, OpenCodeUsageSession>()
  const dailyByKey = new Map<string, OpenCodeUsageDailyAggregate>()
  for (const dbPath of dbPaths) {
    const processed = reusedByPath.get(dbPath) ?? parsedByPath.get(dbPath)
    if (!processed) {
      continue
    }
    processedDatabases.push(processed)
    mergeSessions(sessionsById, processed.sessions)
    mergeDailyAggregates(dailyByKey, processed.dailyAggregates)
  }

  return {
    processedDatabases,
    sessions: finalizeSessions(sessionsById),
    dailyAggregates: sortDailyAggregates(dailyByKey)
  }
}

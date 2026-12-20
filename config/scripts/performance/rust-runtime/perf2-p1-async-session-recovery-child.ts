import { performance } from 'node:perf_hooks'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import Database from '../../../../src/main/sqlite/sync-database.ts'
import { queryAllAgentSessionDomainList } from '../../../../src/main/rust-runtime/agent-session-domain-test-reference.ts'
import { AgentSessionDomainResidentProjection } from '../../../../src/main/rust-runtime/agent-session-domain-resident-projection.ts'

const SyncDatabaseCtor = (Database as unknown as { default?: typeof Database }).default ?? Database

function arg(name: string): string {
  const index = process.argv.indexOf(name)
  const value = index === -1 ? undefined : process.argv[index + 1]
  if (value === undefined) {
    throw new Error(`missing ${name}`)
  }
  return value
}

function percentile(sorted: number[], fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[index] ?? 0
}

function summarize(samples: number[]): { median: number; p95: number; min: number; mean: number } {
  const sorted = [...samples].sort((left, right) => left - right)
  return {
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    min: sorted[0] ?? 0,
    mean: samples.reduce((total, value) => total + value, 0) / Math.max(1, samples.length)
  }
}

function countingSpawner(): { spawnProcess: PipedProcessSpawner; count: () => number } {
  let spawns = 0
  return {
    count: () => spawns,
    spawnProcess: (spec) => {
      spawns += 1
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: stdio is piped for the resident session.
      return spawnProcess(spec) as ChildProcessWithoutNullStreams
    }
  }
}

function touchRecord(db: Database.Database, index: number, updatedAt: number): void {
  const sessionId = `session-${String(index).padStart(8, '0')}`
  const row = db
    .prepare('SELECT record_json FROM agent_session_records WHERE session_id=?')
    .get(sessionId)
  if (!row) {
    throw new Error(`missing fixture row ${sessionId}`)
  }
  const record = JSON.parse(String(row.record_json)) as Record<string, unknown>
  record.updatedAt = updatedAt
  db.prepare('UPDATE agent_session_records SET record_json=? WHERE session_id=?').run(
    JSON.stringify(record),
    sessionId
  )
}

async function main(): Promise<void> {
  const arm = arg('--arm')
  const dbPath = arg('--db')
  const reps = Number(arg('--reps'))
  const warmup = Number(arg('--warmup'))
  const concurrency = Number(arg('--concurrency'))
  const spawner = countingSpawner()
  const durations: number[] = []
  let resultCount = 0
  let processSpawnsInMeasured = 0
  let processSpawnsPerOperation = 0
  let diagnostics: Record<string, unknown> = {}

  if (arm === 'baseline-sync-single' || arm === 'baseline-sync-multi') {
    const channels = arm === 'baseline-sync-single' ? 1 : concurrency
    const queryOnce = (): number => {
      const rows = queryAllAgentSessionDomainList({ databasePath: dbPath, limit: 500 })
      resultCount = rows.length
      return rows.length
    }
    const operation = async (): Promise<void> => {
      await Promise.all(Array.from({ length: channels }, () => Promise.resolve().then(queryOnce)))
    }
    for (let index = 0; index < warmup; index += 1) {
      await operation()
    }
    for (let index = 0; index < reps; index += 1) {
      const startedAt = performance.now()
      await operation()
      durations.push(performance.now() - startedAt)
    }
    processSpawnsPerOperation = channels * Math.ceil(resultCount / 500)
    processSpawnsInMeasured = processSpawnsPerOperation * reps
    diagnostics = { channels, spawnsPerChannelRefresh: Math.ceil(resultCount / 500) }
  } else if (arm === 'resident-first-load') {
    const operation = async (): Promise<void> => {
      const projection = new AgentSessionDomainResidentProjection({
        databasePath: dbPath,
        spawnProcess: spawner.spawnProcess,
        limit: 500
      })
      try {
        const batches = await Promise.all(
          Array.from({ length: concurrency }, () => projection.refresh())
        )
        resultCount = batches.at(-1)?.length ?? 0
        const stats = projection.readStats()
        if (resultCount !== 2_000 || stats.fullSyncs !== 1) {
          throw new Error(
            `first load returned ${resultCount} rows with ${stats.fullSyncs} full syncs`
          )
        }
        if (concurrency > 1 && stats.incrementalRefreshes !== 1) {
          throw new Error(
            `coalesced first load ran ${stats.incrementalRefreshes} trailing refreshes`
          )
        }
      } finally {
        await projection.dispose()
      }
    }
    for (let index = 0; index < warmup; index += 1) {
      await operation()
    }
    const spawnsBefore = spawner.count()
    for (let index = 0; index < reps; index += 1) {
      const startedAt = performance.now()
      await operation()
      durations.push(performance.now() - startedAt)
    }
    processSpawnsInMeasured = spawner.count() - spawnsBefore
    processSpawnsPerOperation = processSpawnsInMeasured / Math.max(1, reps)
    diagnostics = {
      channels: concurrency,
      residentProcessSpawnsTotal: spawner.count(),
      coalescedTrailingRuns: concurrency > 1 ? 1 : 0
    }
  } else if (arm === 'resident-incremental' || arm === 'resident-incremental-noop') {
    const db = new SyncDatabaseCtor(dbPath)
    const projection = new AgentSessionDomainResidentProjection({
      databasePath: dbPath,
      spawnProcess: spawner.spawnProcess,
      limit: 500
    })
    try {
      const initial = await projection.refresh()
      resultCount = initial?.length ?? 0
      const warm = async (step: number): Promise<void> => {
        if (arm === 'resident-incremental') {
          touchRecord(db, step % 2_000, 90_000 + step * 10)
        }
        await projection.refresh()
      }
      for (let index = 0; index < warmup; index += 1) {
        await warm(index)
      }
      const spawnsBefore = spawner.count()
      for (let rep = 0; rep < reps; rep += 1) {
        if (arm === 'resident-incremental') {
          for (let offset = 0; offset < 3; offset += 1) {
            touchRecord(db, (rep * 3 + offset) % 2_000, 100_000 + rep * 1_000 + offset)
          }
        }
        const startedAt = performance.now()
        const rows = await projection.refresh()
        durations.push(performance.now() - startedAt)
        if ((rows?.length ?? 0) !== resultCount) {
          throw new Error('incremental refresh changed row count')
        }
      }
      processSpawnsInMeasured = spawner.count() - spawnsBefore
      processSpawnsPerOperation = processSpawnsInMeasured / Math.max(1, reps)
      const stats = projection.readStats()
      if (stats.fullSyncs !== 1) {
        throw new Error(`incremental refresh unexpectedly full-synced: ${stats.fullSyncs}`)
      }
      diagnostics = {
        channels: 1,
        residentProcessSpawnsTotal: spawner.count(),
        stats,
        rowsAfter: projection.rows()?.length ?? 0
      }
    } finally {
      await projection.dispose()
      db.close()
    }
  } else if (arm === 'resident-multi') {
    const db = new SyncDatabaseCtor(dbPath)
    const projection = new AgentSessionDomainResidentProjection({
      databasePath: dbPath,
      spawnProcess: spawner.spawnProcess,
      limit: 500
    })
    try {
      await projection.refresh()
      resultCount = projection.rows()?.length ?? 0
      const batch = () =>
        Promise.all(Array.from({ length: concurrency }, () => projection.refresh()))
      for (let index = 0; index < warmup; index += 1) {
        await batch()
      }
      const spawnsBefore = spawner.count()
      const expectedRuns = concurrency > 1 ? 2 : 1
      for (let rep = 0; rep < reps; rep += 1) {
        touchRecord(db, rep, 300_000 + rep)
        const statsBefore = projection.readStats()
        const startedAt = performance.now()
        const batches = await batch()
        durations.push(performance.now() - startedAt)
        if (batches.at(-1)?.length !== resultCount) {
          throw new Error('multi-reconnect refresh changed row count')
        }
        const statsAfter = projection.readStats()
        if (statsAfter.incrementalRefreshes - statsBefore.incrementalRefreshes !== expectedRuns) {
          throw new Error(
            `concurrent refresh ran ${statsAfter.incrementalRefreshes - statsBefore.incrementalRefreshes} runs`
          )
        }
      }
      processSpawnsInMeasured = spawner.count() - spawnsBefore
      processSpawnsPerOperation = processSpawnsInMeasured / Math.max(1, reps)
      diagnostics = {
        channels: concurrency,
        refreshRunsPerBatch: expectedRuns,
        residentProcessSpawnsTotal: spawner.count(),
        stats: projection.readStats(),
        rowsAfter: projection.rows()?.length ?? 0
      }
    } finally {
      await projection.dispose()
      db.close()
    }
  } else {
    throw new Error(`unknown arm: ${arm}`)
  }

  process.stdout.write(
    `${JSON.stringify({
      arm,
      concurrency,
      warmup,
      reps,
      ms: summarize(durations),
      samplesMs: durations.map((value) => Number(value.toFixed(3))),
      resultCount,
      processSpawnsPerOperation,
      processSpawnsInMeasured,
      residentProcessSpawnsTotal: spawner.count(),
      ...diagnostics
    })}\n`
  )
}

await main()

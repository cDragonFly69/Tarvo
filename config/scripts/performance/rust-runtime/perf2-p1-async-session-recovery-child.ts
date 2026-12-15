import { performance } from 'node:perf_hooks'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import Database from '../../../../src/main/sqlite/sync-database.ts'
import { queryAllAgentSessionDomainList } from '../../../../src/main/rust-runtime/rust-agent-session-domain-client.ts'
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

function sessionIdFor(index: number): string {
  return `session-${String(index).padStart(8, '0')}`
}

function touchRecord(db: Database.Database, index: number, updatedAt: number): void {
  const sessionId = sessionIdFor(index)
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
  const spawner = countingSpawner()
  let durations: number[] = []
  let spawnsTotal = 0
  let spawnsExtra = 0
  let resultCount = 0
  let diagnostics: Record<string, unknown> = {}

  if (arm === 'baseline-sync-page') {
    for (let index = 0; index < 1; index += 1) {
      queryAllAgentSessionDomainList({ databasePath: dbPath, limit: 500 })
    }
    for (let index = 0; index < reps; index += 1) {
      const startedAt = performance.now()
      const rows = queryAllAgentSessionDomainList({ databasePath: dbPath, limit: 500 })
      durations.push(performance.now() - startedAt)
      resultCount = rows.length
    }
    spawnsTotal = Math.ceil(resultCount / 500) * reps
    diagnostics = { spawnsPerRefresh: Math.ceil(resultCount / 500) }
  } else if (arm === 'resident-full') {
    for (let index = 0; index < 2; index += 1) {
      const warm = new AgentSessionDomainResidentProjection({
        databasePath: dbPath,
        spawnProcess: spawner.spawnProcess,
        limit: 500
      })
      await warm.refresh()
      await warm.dispose()
    }
    const spawnsBefore = spawner.count()
    for (let index = 0; index < reps; index += 1) {
      const projection = new AgentSessionDomainResidentProjection({
        databasePath: dbPath,
        spawnProcess: spawner.spawnProcess,
        limit: 500
      })
      try {
        const startedAt = performance.now()
        const rows = await projection.refresh()
        durations.push(performance.now() - startedAt)
        resultCount = rows?.length ?? 0
        if (projection.readStats().fullSyncs !== 1) {
          throw new Error('resident full sync expected exactly one full sync')
        }
        if (resultCount !== 2_000) {
          throw new Error(`resident full sync returned ${resultCount} rows`)
        }
      } finally {
        await projection.dispose()
      }
    }
    spawnsTotal = spawner.count() - spawnsBefore
    diagnostics = { spawnsPerRefresh: spawnsTotal / reps }
  } else if (arm === 'resident-incremental') {
    const db = new SyncDatabaseCtor(dbPath)
    const projection = new AgentSessionDomainResidentProjection({
      databasePath: dbPath,
      spawnProcess: spawner.spawnProcess,
      limit: 500
    })
    try {
      const initial = await projection.refresh()
      resultCount = initial?.length ?? 0
      const spawnsBeforeIncremental = spawner.count()
      for (let rep = 0; rep < reps; rep += 1) {
        for (let offset = 0; offset < 3; offset += 1) {
          touchRecord(db, (rep * 3 + offset) % 2_000, 100_000 + rep * 1_000 + offset)
        }
        const startedAt = performance.now()
        const rows = await projection.refresh()
        durations.push(performance.now() - startedAt)
        if ((rows?.length ?? 0) !== resultCount) {
          throw new Error('incremental refresh changed row count')
        }
      }
      spawnsExtra = spawner.count() - spawnsBeforeIncremental
      spawnsTotal = spawner.count()
      const stats = projection.readStats()
      diagnostics = { stats, rowsAfter: projection.rows()?.length ?? 0 }
      if (stats.fullSyncs !== 1) {
        throw new Error(`incremental refresh unexpectedly full-synced: ${stats.fullSyncs}`)
      }
    } finally {
      await projection.dispose()
      db.close()
    }
  } else if (arm === 'resident-incremental-noop') {
    const projection = new AgentSessionDomainResidentProjection({
      databasePath: dbPath,
      spawnProcess: spawner.spawnProcess,
      limit: 500
    })
    try {
      const initial = await projection.refresh()
      resultCount = initial?.length ?? 0
      const spawnsBeforeIncremental = spawner.count()
      for (let rep = 0; rep < reps; rep += 1) {
        const startedAt = performance.now()
        const rows = await projection.refresh()
        durations.push(performance.now() - startedAt)
        resultCount = rows?.length ?? 0
      }
      spawnsExtra = spawner.count() - spawnsBeforeIncremental
      spawnsTotal = spawner.count()
      diagnostics = { stats: projection.readStats(), rowsAfter: projection.rows()?.length ?? 0 }
    } finally {
      await projection.dispose()
    }
  } else if (arm === 'resident-multi-reconnect') {
    const db = new SyncDatabaseCtor(dbPath)
    const projection = new AgentSessionDomainResidentProjection({
      databasePath: dbPath,
      spawnProcess: spawner.spawnProcess,
      limit: 500
    })
    try {
      await projection.refresh()
      const spawnsBeforeReconnect = spawner.count()
      for (let rep = 0; rep < reps; rep += 1) {
        touchRecord(db, rep, 200_000 + rep)
        const startedAt = performance.now()
        const batches = await Promise.all(Array.from({ length: 8 }, () => projection.refresh()))
        durations.push(performance.now() - startedAt)
        resultCount = batches.at(-1)?.length ?? 0
        if (resultCount !== 2_000) {
          throw new Error(`multi-reconnect refresh returned ${resultCount} rows`)
        }
      }
      spawnsExtra = spawner.count() - spawnsBeforeReconnect
      spawnsTotal = spawner.count()
      diagnostics = { stats: projection.readStats(), concurrentReconnects: 8 }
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
      reps,
      ms: summarize(durations),
      samplesMs: durations.map((value) => Number(value.toFixed(3))),
      resultCount,
      spawnsTotal,
      spawnsExtra,
      ...diagnostics
    })}\n`
  )
}

await main()

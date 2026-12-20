import { chmodSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from '../../../../src/main/sqlite/sync-database.ts'
import { queryAllAgentSessionDomainList } from '../../../../src/main/rust-runtime/agent-session-domain-test-reference.ts'
import { AgentSessionDomainResidentProjection } from '../../../../src/main/rust-runtime/agent-session-domain-resident-projection.ts'

const SyncDatabaseCtor = (Database as unknown as { default?: typeof Database }).default ?? Database

function updateFixtureRecord(db: Database.Database, sessionId: string, updatedAt: number): void {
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

export async function verifySpawnCounts(args: {
  workRoot: string
  baseDbPath: string
  binary: string
}): Promise<Record<string, unknown>> {
  const { workRoot, baseDbPath, binary } = args
  const wrapper = join(workRoot, 'tavro-rust-wrapper.sh')
  const log = join(workRoot, 'spawn.log')
  writeFileSync(
    wrapper,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "$TAVRO_BENCH_SPAWN_LOG"\nexec "$TAVRO_BENCH_REAL_BINARY" "$@"\n`
  )
  chmodSync(wrapper, 0o755)
  writeFileSync(log, '')
  const priorPath = process.env.TAVRO_RUST_RUNTIME_PATH
  process.env.TAVRO_RUST_RUNTIME_PATH = wrapper
  process.env.TAVRO_BENCH_SPAWN_LOG = log
  process.env.TAVRO_BENCH_REAL_BINARY = binary
  const lines = (): string[] =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0)
  const resetLog = (): void => writeFileSync(log, '')
  try {
    const baselineCounts: Record<string, number> = {}
    for (const channels of [1, 6, 8]) {
      const dbPath = join(workRoot, `spawn-baseline-${channels}.db`)
      copyFileSync(baseDbPath, dbPath)
      resetLog()
      for (let index = 0; index < channels; index += 1) {
        queryAllAgentSessionDomainList({ databasePath: dbPath, limit: 500, executable: wrapper })
      }
      baselineCounts[`channels${channels}`] = lines().length
    }

    const residentDbPath = join(workRoot, 'spawn-resident.db')
    copyFileSync(baseDbPath, residentDbPath)
    resetLog()
    const projection = new AgentSessionDomainResidentProjection({
      databasePath: residentDbPath,
      executable: wrapper,
      limit: 500
    })
    try {
      await projection.refresh()
      const residentInitialSpawns = lines().length
      const db = new SyncDatabaseCtor(residentDbPath)
      try {
        updateFixtureRecord(db, 'session-00000000', 9_000_000)
        await projection.refresh()
        const residentIncrementalSpawns = lines().length - residentInitialSpawns
        updateFixtureRecord(db, 'session-00000001', 9_000_100)
        const batches = await Promise.all(Array.from({ length: 8 }, () => projection.refresh()))
        if (batches.at(-1)?.length !== 2_000) {
          throw new Error('resident concurrent refresh returned unexpected rows')
        }
        const residentConcurrentSubscribeSpawns = lines().length - residentInitialSpawns
        return {
          baselineFullRefreshSpawns: {
            singleSubscribe: baselineCounts.channels1,
            sixSubscribe: baselineCounts.channels6,
            eightSubscribe: baselineCounts.channels8
          },
          residentInitialSpawns,
          residentIncrementalSpawns,
          residentConcurrentSubscribeSpawns,
          residentRows: projection.rows()?.length ?? 0,
          residentStats: projection.readStats(),
          logCommands: [...new Set(lines().map((line) => line.split(' ')[0] ?? ''))]
        }
      } finally {
        db.close()
      }
    } finally {
      await projection.dispose()
    }
  } finally {
    if (priorPath === undefined) {
      delete process.env.TAVRO_RUST_RUNTIME_PATH
    } else {
      process.env.TAVRO_RUST_RUNTIME_PATH = priorPath
    }
    delete process.env.TAVRO_BENCH_SPAWN_LOG
    delete process.env.TAVRO_BENCH_REAL_BINARY
  }
}

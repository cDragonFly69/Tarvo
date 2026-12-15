import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import Database from '../../../../src/main/sqlite/sync-database.ts'
import { createBenchmarkDatabase } from './main-cold-start-fixture.ts'
import { releaseBinaryPath as binary } from './main-cold-start-verify.ts'
import { queryAllAgentSessionDomainList } from '../../../../src/main/rust-runtime/rust-agent-session-domain-client.ts'
import { AgentSessionDomainResidentProjection } from '../../../../src/main/rust-runtime/agent-session-domain-resident-projection.ts'

const SyncDatabaseCtor = (Database as unknown as { default?: typeof Database }).default ?? Database

const root = resolve(import.meta.dirname, '../../../..')
const childPath = join(import.meta.dirname, 'perf2-p1-async-session-recovery-child.ts')
const tsx = join(root, 'node_modules/.bin/tsx')
const outIndex = process.argv.indexOf('--out')
const outPath =
  outIndex !== -1 && process.argv[outIndex + 1]
    ? resolve(process.argv[outIndex + 1]!)
    : join(
        root,
        'docs/reports/assets/2026-12-15-perf2-p1-async-resident-session-recovery/benchmark.json'
      )

const arms: { arm: string; reps: number }[] = [
  { arm: 'baseline-sync-page', reps: 12 },
  { arm: 'resident-full', reps: 10 },
  { arm: 'resident-incremental', reps: 15 },
  { arm: 'resident-incremental-noop', reps: 20 },
  { arm: 'resident-multi-reconnect', reps: 10 }
]

function runChild(arm: string, dbPath: string, reps: number): Record<string, unknown> {
  const result = spawnSync(
    tsx,
    ['--conditions=tavro-source', childPath, '--arm', arm, '--db', dbPath, '--reps', String(reps)],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 240_000,
      env: {
        ...process.env,
        TAVRO_RUST_RUNTIME_PATH: binary
      }
    }
  )
  if (result.status !== 0) {
    throw new Error(`benchmark arm ${arm} failed (${String(result.status)}): ${result.stderr}`)
  }
  const lines = result.stdout
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('{'))
  const last = lines.at(-1)
  if (!last) {
    throw new Error(`benchmark arm ${arm} emitted no JSON: ${result.stdout}`)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: child emits one JSON result object.
  return JSON.parse(last) as Record<string, unknown>
}

async function verifySpawnCounts(
  workRoot: string,
  baseDbPath: string
): Promise<Record<string, unknown>> {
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
  const spawnLines = (): string[] =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0)
  try {
    const syncDbPath = join(workRoot, 'spawn-sync.db')
    copyFileSync(baseDbPath, syncDbPath)
    writeFileSync(log, '')
    const rows = queryAllAgentSessionDomainList({
      databasePath: syncDbPath,
      limit: 500,
      executable: wrapper
    })
    const baselineFullRefreshSpawns = spawnLines().length

    const residentDbPath = join(workRoot, 'spawn-resident.db')
    copyFileSync(baseDbPath, residentDbPath)
    writeFileSync(log, '')
    const projection = new AgentSessionDomainResidentProjection({
      databasePath: residentDbPath,
      executable: wrapper,
      limit: 500
    })
    try {
      await projection.refresh()
      const residentInitialSpawns = spawnLines().length
      const db = new SyncDatabaseCtor(residentDbPath)
      try {
        const sessionId = 'session-00000000'
        const row = db
          .prepare('SELECT record_json FROM agent_session_records WHERE session_id=?')
          .get(sessionId)
        const record = JSON.parse(String(row?.record_json)) as Record<string, unknown>
        record.updatedAt = 9_000_000
        db.prepare('UPDATE agent_session_records SET record_json=? WHERE session_id=?').run(
          JSON.stringify(record),
          sessionId
        )
        await projection.refresh()
      } finally {
        db.close()
      }
      const residentExtraIncrementalSpawns = spawnLines().length - residentInitialSpawns
      return {
        baselineFullRefreshSpawns,
        baselineRows: rows.length,
        residentInitialSpawns,
        residentExtraIncrementalSpawns,
        residentRows: projection.rows()?.length ?? 0,
        residentStats: projection.readStats(),
        logCommands: [...new Set(spawnLines())]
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

async function main(): Promise<void> {
  const binaryHash = createHash('sha256').update(readFileSync(binary)).digest('hex')
  const workRoot = mkdtempSync(join(tmpdir(), 'tavro-perf2-p1-session-bench-'))
  try {
    const fixture = createBenchmarkDatabase(workRoot)
    const results: Record<string, Record<string, unknown>> = {}
    for (const { arm, reps } of arms) {
      const dbPath = join(workRoot, `${arm}.db`)
      copyFileSync(fixture.dbPath, dbPath)
      results[arm] = runChild(arm, dbPath, reps)
    }
    const spawnCountVerification = await verifySpawnCounts(workRoot, fixture.dbPath)
    const report = {
      generatedAt: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      loadavg: loadavg(),
      binary: { path: binary, sha256: binaryHash },
      fixture: { sessions: fixture.count },
      note: '会话读取链路耗时与进程创建对照；不代表整包启动或渲染提速。',
      benchmarks: results,
      spawnCountVerification
    }
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`)
    console.log(
      JSON.stringify({ outPath, binaryHash, benchmarks: results, spawnCountVerification }, null, 2)
    )
  } finally {
    rmSync(workRoot, { recursive: true, force: true })
  }
}

await main()

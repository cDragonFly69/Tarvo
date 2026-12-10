import { setSpawnObserver } from '@tavro/process-host/spawn-observer'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import Database from '../sqlite/sync-database'
import { parseOpenCodeUsageDatabase, scanOpenCodeUsageDatabases } from './scanner'
import type { OpenCodeUsagePersistedDatabase } from './types'
import { writeOpenCodeUsageDatabase } from './opencode-usage-sqlite-fixture'
import { createRustUsageAccumulator } from '../usage/rollups/rust-usage-aggregation'

type Fixture = {
  name: string
  statements: { sql: string; params: (string | number | null)[] }[]
  denied?: string[]
  expected: Omit<OpenCodeUsagePersistedDatabase, 'path' | 'size' | 'mtimeMs'>
}

test('real SQLite generations preserve frozen full projections and session claims', async () => {
  const fixture: { nowMs: number; cases: Fixture[] } = JSON.parse(
    await readFile(
      join(
        process.cwd(),
        'native/tavro-rust/crates/tavro-usage/tests/fixtures/opencode-sqlite.json'
      ),
      'utf8'
    )
  )
  const directory = await mkdtemp(join(tmpdir(), 'tavro-opencode-frozen-'))
  const clock = vi.spyOn(Date, 'now').mockReturnValue(fixture.nowMs)
  const previousTimezone = process.env.TZ
  process.env.TZ = 'UTC'
  try {
    for (const [index, example] of fixture.cases.entries()) {
      const path = join(directory, `${index}.db`)
      const database = new Database(path)
      try {
        for (const statement of example.statements) {
          database.prepare(statement.sql).run(...statement.params)
        }
      } finally {
        database.close()
      }
      const before = await readFile(path)
      const result = await parseOpenCodeUsageDatabase(path, () => null, {
        claimSession: (id) => !example.denied?.includes(id)
      })
      expect(result, example.name).toEqual({
        ...example.expected,
        path,
        size: result.size,
        mtimeMs: result.mtimeMs,
        walFingerprint: null
      })
      expect(await readFile(path), example.name).toEqual(before)
    }
  } finally {
    clock.mockRestore()
    if (previousTimezone === undefined) {
      delete process.env.TZ
    } else {
      process.env.TZ = previousTimezone
    }
    await rm(directory, { recursive: true, force: true })
  }
})

test('WAL writes during attribution cannot mix session totals and message snapshots', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-opencode-snapshot-'))
  const path = join(directory, 'opencode.db')
  const now = Date.now()
  writeOpenCodeUsageDatabase(path, {
    generation: 'v2-only',
    v2Sessions: [{ id: 'snapshot', directory, tokensInput: 10, timeUpdated: now - 1000 }]
  })
  const writer = new Database(path)
  const data = (input: number) =>
    JSON.stringify({ tokens: { input }, time: { completed: now - 1000 }, cost: 0 })
  try {
    writer.pragma('journal_mode = WAL')
    writer
      .prepare(
        'INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run('message', 'snapshot', 'assistant', 1, now - 1000, now - 1000, data(10))
    let claimed = 0
    const first = await parseOpenCodeUsageDatabase(path, () => null, {
      claimSession: () => {
        claimed++
        writer.exec('BEGIN IMMEDIATE')
        writer.prepare('UPDATE session_v2 SET tokens_input=? WHERE id=?').run(20, 'snapshot')
        writer.prepare('UPDATE session_message SET data=? WHERE id=?').run(data(20), 'message')
        writer.exec('COMMIT')
        return true
      }
    })
    expect(claimed).toBe(1)
    expect(first.sessions[0]).toMatchObject({
      totalTokens: 10,
      hourlyUnavailable: false,
      usageEvents: [{ totalTokens: 10 }]
    })
    const second = await parseOpenCodeUsageDatabase(path, () => null)
    expect(second.sessions[0]).toMatchObject({
      totalTokens: 20,
      hourlyUnavailable: false,
      usageEvents: [{ totalTokens: 20 }]
    })
  } finally {
    writer.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('bounded database batches reject duplicate attribution and aborted reads release locks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-opencode-batches-'))
  const path = join(directory, 'opencode.db')
  writeOpenCodeUsageDatabase(path, {
    generation: 'v1',
    legacySessions: Array.from({ length: 2050 }, (_, i) => ({
      id: `s${i}`,
      directory,
      tokensInput: 1
    }))
  })
  const accumulator = createRustUsageAccumulator('opencode', 'retained', { sqliteDatabase: path })
  try {
    const first = await accumulator.nextDatabaseBatch()
    expect(first).toMatchObject({ kind: 'opencodeBatch', done: false })
    const attribution = {
      index: 0,
      day: '2026-12-08',
      projectKey: 'unscoped',
      projectLabel: 'Unknown location',
      repoId: null,
      worktreeId: null
    }
    await accumulator.attributeRawRecords([attribution, attribution])
    await expect(accumulator.nextDatabaseBatch()).rejects.toThrow('already attributed OpenCode')
  } finally {
    await accumulator.abort()
  }
  try {
    const cancelled = createRustUsageAccumulator('opencode', 'retained', { sqliteDatabase: path })
    try {
      await cancelled.nextDatabaseBatch()
    } finally {
      await cancelled.abort()
    }
    const writer = new Database(path)
    try {
      writer.exec('BEGIN EXCLUSIVE; UPDATE session SET tokens_input=2; COMMIT')
    } finally {
      writer.close()
    }
    const seen = new Set<string>()
    const result = await parseOpenCodeUsageDatabase(path, () => null, {
      claimSession: (id) => {
        expect(seen.has(id)).toBe(false)
        seen.add(id)
        return !id.endsWith('0')
      }
    })
    expect(seen.size).toBe(2050)
    expect(result.ownedSessionIds).toHaveLength(1845)
    expect(result.sessions).toHaveLength(1845)
    expect(result.hasDeferredClaims).toBe(true)
    expect(result.dailyAggregates.reduce((sum, row) => sum + row.totalTokens, 0)).toBe(3690)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('live databases reclaim backup ownership and backups reclaim deleted owners', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-opencode-owners-'))
  const live = join(directory, 'opencode', 'opencode.db')
  const backup = join(directory, 'opencode', 'opencode-backup.db')
  vi.stubEnv('XDG_DATA_HOME', directory)
  vi.stubEnv('OPENCODE_DB', '')
  try {
    const spec = {
      generation: 'v2-only' as const,
      v2Sessions: [{ id: 'shared', directory, tokensInput: 10 }]
    }
    writeOpenCodeUsageDatabase(backup, spec)
    const first = await scanOpenCodeUsageDatabases([], [])
    expect(first.sessions.map((session) => session.totalTokens)).toEqual([10])
    expect(first.processedDatabases[0].ownedSessionIds).toEqual(['shared'])
    writeOpenCodeUsageDatabase(live, {
      ...spec,
      v2Sessions: [{ id: 'shared', directory, tokensInput: 20 }]
    })
    const second = await scanOpenCodeUsageDatabases([], first.processedDatabases)
    expect(second.sessions.map((session) => session.totalTokens)).toEqual([20])
    expect(
      second.processedDatabases.find((database) => database.path === live)?.ownedSessionIds
    ).toEqual(['shared'])
    expect(second.processedDatabases.find((database) => database.path === backup)).toMatchObject({
      ownedSessionIds: [],
      hasDeferredClaims: true
    })
    await rm(live)
    const third = await scanOpenCodeUsageDatabases([], second.processedDatabases)
    expect(third.sessions.map((session) => session.totalTokens)).toEqual([10])
    expect(third.processedDatabases[0].ownedSessionIds).toEqual(['shared'])
  } finally {
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  }
})

test('invalidates a cached projection for WAL-only commits and records a stable signature', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-opencode-wal-usage-'))
  const path = join(directory, 'opencode', 'opencode.db')
  vi.stubEnv('XDG_DATA_HOME', directory)
  vi.stubEnv('OPENCODE_DB', '')
  let writer: Database | undefined
  try {
    writeOpenCodeUsageDatabase(path, {
      generation: 'v2-only',
      v2Sessions: [{ id: 'synthetic-wal', directory, tokensInput: 10 }]
    })
    writer = new Database(path)
    writer.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;')
    writer.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    const next = async (previous: OpenCodeUsagePersistedDatabase[] = []) => {
      let parsed = 0
      const projection = await scanOpenCodeUsageDatabases(
        [],
        previous,
        (count) => (parsed += count)
      )
      return { ...projection, parsed }
    }
    const initial = await next()
    expect(initial.sessions[0].totalTokens).toBe(10)
    expect(initial.processedDatabases[0].walFingerprint).toBeNull()
    expect((await next(initial.processedDatabases)).parsed).toBe(0)
    const [{ walFingerprint: _unknownWal, ...legacyClean }] = initial.processedDatabases
    expect((await next([legacyClean])).parsed).toBe(1)
    const main = await stat(path)
    const update = writer.prepare(
      "UPDATE session_v2 SET tokens_input = ? WHERE id = 'synthetic-wal'"
    )
    update.run(20)
    const created = await next(initial.processedDatabases)
    expect(created.sessions[0].totalTokens).toBe(20)
    expect(created.parsed).toBe(1)
    expect(created.processedDatabases[0].walFingerprint).toEqual(expect.any(String))
    update.run(30)
    const changed = await next(created.processedDatabases)
    expect(changed.sessions[0].totalTokens).toBe(30)
    expect(changed.parsed).toBe(1)
    expect(changed.processedDatabases[0].walFingerprint).not.toBe(
      created.processedDatabases[0].walFingerprint
    )
    const sameMain = await stat(path)
    expect([sameMain.size, sameMain.mtimeMs]).toEqual([main.size, main.mtimeMs])
    expect((await next(changed.processedDatabases)).parsed).toBe(0)

    const [{ walFingerprint: _legacyMissing, ...legacy }] = changed.processedDatabases
    expect((await next([legacy])).parsed).toBe(1)

    // A normal commit after the initial file check must prevent this scan from publishing.
    let committedDuringScan = false
    setSpawnObserver((_program, args) => {
      const pathFlag = args.indexOf('--opencode-database')
      if (
        !committedDuringScan &&
        args[0] === 'usage' &&
        pathFlag !== -1 &&
        args[pathFlag + 1] === path
      ) {
        update.run(40)
        committedDuringScan = true
      }
    })
    try {
      await expect(next()).rejects.toThrow('OpenCode usage database changed while scanning.')
    } finally {
      setSpawnObserver(null)
    }
    expect(committedDuringScan).toBe(true)
    const recovered = await next(changed.processedDatabases)
    expect(recovered.sessions[0].totalTokens).toBe(40)

    writer.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    writer.close()
    writer = undefined
    const checkpointed = await next(recovered.processedDatabases)
    expect(checkpointed.sessions[0].totalTokens).toBe(40)
    expect(checkpointed.parsed).toBe(1)
    expect(checkpointed.processedDatabases[0].walFingerprint).toBeNull()
    expect((await next(checkpointed.processedDatabases)).parsed).toBe(0)
  } finally {
    writer?.close()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  }
})

test('invalid dates, malformed SQLite JSON and oversized records fail without partial totals', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-opencode-errors-'))
  const path = join(directory, 'opencode.db')
  writeOpenCodeUsageDatabase(path, {
    generation: 'v2-only',
    v2Sessions: [{ id: 'bad', directory }]
  })
  try {
    const inputs = [
      ['{broken', 'malformed JSON'],
      [
        JSON.stringify({ tokens: { input: 1 }, time: { completed: 8640000000000001 } }),
        'JavaScript Date range'
      ],
      [JSON.stringify({ tokens: { input: 1e308, output: 1e308 } }), 'token counts must be finite'],
      [
        JSON.stringify({ tokens: { input: 1 }, text: 'x'.repeat(8 * 1024 * 1024) }),
        'row exceeds 8 MiB'
      ]
    ]
    for (const [data, error] of inputs) {
      const writer = new Database(path)
      try {
        writer
          .prepare(
            'INSERT OR REPLACE INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)'
          )
          .run('bad', 'bad', 'assistant', 1, Date.now(), Date.now(), data)
      } finally {
        writer.close()
      }
      await expect(parseOpenCodeUsageDatabase(path, () => null)).rejects.toThrow(error)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

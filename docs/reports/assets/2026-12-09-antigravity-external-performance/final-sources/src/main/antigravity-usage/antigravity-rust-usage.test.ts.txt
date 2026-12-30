import { spawnProcess } from '@tavro/process-host'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, realpath, rm, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import Database from '../sqlite/sync-database'
import { createRustUsageProcess } from '../usage/rollups/rust-usage-process'
import { makeAntigravityUsageCache } from './antigravity-usage-cache'
import { readAntigravityUsage } from './antigravity-usage-reader'
import { AntigravityUsageScanner } from './antigravity-usage-scanner'
import { buildAntigravityUsageSnapshot } from './antigravity-usage-snapshot'
import { AntigravityJournalUsageScan } from './journal-usage-scan'
import {
  resolveAntigravityDatabasesWithRust,
  scanAntigravityJournalWithRust
} from './rust-antigravity-usage'
import {
  parseAntigravityExternalResponse,
  type AntigravityExternalRustResult
} from './rust-antigravity-usage-codec'

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    return Object.fromEntries(entries.map(([key, item]) => [key, canonical(item)]))
  }
  return value
}

function encodeVarint(value: number): number[] {
  const out: number[] = []
  let remaining = value
  while (remaining >= 0x80) {
    out.push((remaining & 0x7f) | 0x80)
    remaining = Math.floor(remaining / 128)
  }
  out.push(remaining)
  return out
}

function fieldVarint(fieldNumber: number, value: number): Uint8Array {
  return Uint8Array.from([...encodeVarint((fieldNumber << 3) | 0), ...encodeVarint(value)])
}

function fieldBytes(fieldNumber: number, payload: Uint8Array): Uint8Array {
  const header = encodeVarint((fieldNumber << 3) | 2)
  const length = encodeVarint(payload.length)
  const out = new Uint8Array(header.length + length.length + payload.length)
  out.set(header, 0)
  out.set(length, header.length)
  out.set(payload, header.length + length.length)
  return out
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

describe('Rust Antigravity SQLite/protobuf/journal parity and lifecycle', () => {
  it('matches frozen baseline external databases, journal scan, and snapshots through real tavro-rust', async () => {
    const fixturePath = resolve(
      'native/tavro-rust/crates/tavro-usage/tests/fixtures/antigravity-usage.json'
    )
    const parsedFixture: unknown = JSON.parse(await readFile(fixturePath, 'utf8'))
    if (!parsedFixture || typeof parsedFixture !== 'object') {
      throw new Error('Invalid Antigravity fixture JSON')
    }
    const fixtureObj = Object.fromEntries(Object.entries(parsedFixture))
    const fallbackMs = Number(fixtureObj.fallbackMs)
    const externalBlobs = Object.fromEntries(Object.entries(fixtureObj.externalBlobs ?? {}))
    const db1Blobs = Object.fromEntries(Object.entries(externalBlobs.db1 ?? {}))
    const db2Blobs = Object.fromEntries(Object.entries(externalBlobs.db2 ?? {}))
    const db3Blobs = Object.fromEntries(Object.entries(externalBlobs.db3 ?? {}))
    const expected = Object.fromEntries(Object.entries(fixtureObj.expected ?? {}))
    const expectedJournal = Object.fromEntries(Object.entries(expected.journalScanResult ?? {}))
    const readBlobRows = (value: unknown): { idx: number; dataBase64: string | null }[] =>
      Array.isArray(value)
        ? value.map((item) => {
            const row = Object.fromEntries(Object.entries(item ?? {}))
            return {
              idx: Number(row.idx),
              dataBase64: typeof row.dataBase64 === 'string' ? row.dataBase64 : null
            }
          })
        : []
    const trajectoryBlobs = Array.isArray(db1Blobs.trajectoryBlobs)
      ? db1Blobs.trajectoryBlobs.filter((item): item is string => typeof item === 'string')
      : []

    const dir = await mkdtemp(join(tmpdir(), 'tavro-agy-rust-parity-'))
    const prevTz = process.env.TZ
    process.env.TZ = 'UTC'
    try {
      const convA = join(dir, 'convA')
      const convB = join(dir, 'convB')
      await mkdir(convA, { recursive: true })
      await mkdir(convB, { recursive: true })

      const db1Path = join(convA, 'session-alpha.db')
      const db1 = new Database(db1Path)
      db1.exec(
        'CREATE TABLE gen_metadata(idx INTEGER, data BLOB); CREATE TABLE steps(idx INTEGER, metadata BLOB); CREATE TABLE trajectory_metadata_blob(data BLOB);'
      )
      for (const row of readBlobRows(db1Blobs.genMetadata)) {
        db1
          .prepare('INSERT INTO gen_metadata VALUES (?, ?)')
          .run(row.idx, Buffer.from(row.dataBase64 ?? '', 'base64'))
      }
      for (const blob of trajectoryBlobs) {
        db1
          .prepare('INSERT INTO trajectory_metadata_blob VALUES (?)')
          .run(Buffer.from(blob, 'base64'))
      }
      for (const row of readBlobRows(db1Blobs.steps)) {
        db1
          .prepare('INSERT INTO steps VALUES (?, ?)')
          .run(row.idx, row.dataBase64 === null ? null : Buffer.from(row.dataBase64, 'base64'))
      }
      db1.close()

      const db2Path = join(convB, 'session-beta.db')
      const db2 = new Database(db2Path)
      db2.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      for (const row of readBlobRows(db2Blobs.steps)) {
        db2
          .prepare('INSERT INTO steps VALUES (?, ?)')
          .run(row.idx, Buffer.from(row.dataBase64 ?? '', 'base64'))
      }
      db2.close()

      const db3Path = join(convB, 'session-gamma.db')
      const db3 = new Database(db3Path)
      db3.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      for (const row of readBlobRows(db3Blobs.steps)) {
        db3
          .prepare('INSERT INTO steps VALUES (?, ?)')
          .run(row.idx, Buffer.from(row.dataBase64 ?? '', 'base64'))
      }
      db3.close()

      const db4Path = join(convB, 'session-empty.db')
      const db4 = new Database(db4Path)
      db4.exec('CREATE TABLE unrelated(id INTEGER);')
      db4.close()

      const fallbackDate = new Date(fallbackMs)
      for (const p of [db1Path, db2Path, db3Path, db4Path]) {
        await utimes(p, fallbackDate, fallbackDate)
      }

      const journalPath = join(dir, 'agent-session-domain.db')
      const jdb = new Database(journalPath)
      jdb.exec(`
        CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT);
        CREATE TABLE journal_chat_state(session_id TEXT, epoch TEXT, last_sequence INTEGER);
        CREATE TABLE journal_items(session_id TEXT, item_id TEXT, revision INTEGER, kind TEXT, root INTEGER, payload_json TEXT);
      `)
      jdb
        .prepare('INSERT INTO agent_session_records VALUES (?, ?)')
        .run('s-agy-1', JSON.stringify({ provider: 'antigravity' }))
      jdb
        .prepare('INSERT INTO agent_session_records VALUES (?, ?)')
        .run('s-claude-ignored', JSON.stringify({ provider: 'claude' }))
      jdb.prepare('INSERT INTO journal_chat_state VALUES (?, ?, ?)').run('s-agy-1', 'ep-1', 4)
      const longModel = `model-${'x'.repeat(260)}`
      const addItem = jdb.prepare('INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)')
      addItem.run(
        's-agy-1',
        'turn-1',
        1,
        'turn',
        1,
        JSON.stringify({
          body: {
            kind: 'turn',
            state: 'completed',
            completedAt: Date.parse('2026-12-07T12:00:00.000Z'),
            tokenUsage: {
              scope: 'turn',
              model: 'old-model',
              tokens: {
                inputTokens: 10,
                cacheReadInputTokens: 1,
                cacheCreationInputTokens: 2,
                outputTokens: 3
              }
            }
          }
        })
      )
      addItem.run(
        's-agy-1',
        'turn-1',
        2,
        'turn',
        1,
        JSON.stringify({
          body: {
            kind: 'turn',
            state: 'completed',
            completedAt: Date.parse('2026-12-07T12:00:00.000Z'),
            tokenUsage: {
              scope: 'turn',
              model: longModel,
              tokens: {
                inputTokens: 100,
                cacheReadInputTokens: 20,
                cacheCreationInputTokens: 10,
                outputTokens: 5
              }
            }
          }
        })
      )
      addItem.run(
        's-agy-1',
        'turn-missing-scope',
        1,
        'turn',
        1,
        JSON.stringify({
          observedAt: Date.parse('2026-12-07T12:05:00.000Z'),
          body: {
            kind: 'turn',
            state: 'interrupted',
            tokenUsage: {
              scope: 'last-request',
              model: 'gemini-3.1-pro',
              tokens: {
                inputTokens: 50,
                cacheReadInputTokens: 0,
                cacheCreationInputTokens: 0,
                outputTokens: 5
              }
            }
          }
        })
      )
      addItem.run(
        's-agy-1',
        'turn-unverifiable',
        1,
        'turn',
        1,
        JSON.stringify({
          observedAt: Date.parse('2026-12-07T12:10:00.000Z'),
          body: {
            kind: 'turn',
            state: 'unverifiable',
            contextUsage: { used: { tokens: 999999 } }
          }
        })
      )
      addItem.run(
        's-agy-1',
        'turn-running-ignored',
        1,
        'turn',
        1,
        JSON.stringify({
          observedAt: Date.parse('2026-12-07T12:15:00.000Z'),
          body: { kind: 'turn', state: 'running' }
        })
      )
      addItem.run(
        's-agy-1',
        'turn-nonroot-ignored',
        1,
        'turn',
        0,
        JSON.stringify({
          observedAt: Date.parse('2026-12-07T12:16:00.000Z'),
          body: { kind: 'turn', state: 'completed' }
        })
      )
      addItem.run(
        's-agy-1',
        'turn-negative-token',
        1,
        'turn',
        1,
        JSON.stringify({
          observedAt: Date.parse('2026-12-07T12:17:00.000Z'),
          body: {
            kind: 'turn',
            state: 'completed',
            tokenUsage: {
              scope: 'turn',
              tokens: {
                inputTokens: 10,
                cacheReadInputTokens: 0,
                cacheCreationInputTokens: 0,
                outputTokens: -1
              }
            }
          }
        })
      )
      jdb.close()

      const cache = makeAntigravityUsageCache()
      const merged = await readAntigravityUsage([convA, convB], 0, cache)
      expect(merged.errors).toEqual([])
      const normalizedFiles = merged.files.map((file) => ({
        root: file.root.replaceAll(dir, '<TMP>'),
        path: file.path.replaceAll(dir, '<TMP>'),
        records: file.records
      }))
      expect(canonical(normalizedFiles)).toEqual(expected.mergedFiles)
      for (const [path, key] of [
        [db1Path, 'db1Data'],
        [db2Path, 'db2Data'],
        [db3Path, 'db3Data'],
        [db4Path, 'db4Data']
      ]) {
        const entry = cache.databases.get(await realpath(path))
        expect(entry).toBeDefined()
        const data = entry!.data
        expect(
          canonical(
            data === null
              ? null
              : {
                  candidates: data.candidates,
                  models: Object.fromEntries(data.models)
                }
          )
        ).toEqual(expected[key])
      }

      // Warm cache hit returns exact same files
      const warm = await readAntigravityUsage([convA, convB], 0, cache)
      expect(warm.files).toEqual(merged.files)

      // Journal scan parity
      const journalScanner = new AntigravityJournalUsageScan()
      const journalResult = await journalScanner.scan(journalPath)
      expect(canonical(journalResult.events)).toEqual(expectedJournal.events)

      // Full AntigravityUsageScanner + snapshot parity (cost unknown + unpriced models)
      const scanner = new AntigravityUsageScanner(dir, [convA, convB])
      const fullScan = await scanner.scan()
      const scanState = {
        enabled: true,
        isScanning: false,
        lastScanStartedAt: 0,
        lastScanCompletedAt: 0,
        lastScanError: null,
        hasAnyAntigravityData: true
      }
      const snapshotTavro = buildAntigravityUsageSnapshot({
        enabled: true,
        entries: fullScan.journalEntries,
        scanState,
        scope: 'tavro',
        range: 'all'
      })
      const snapshotAll = buildAntigravityUsageSnapshot({
        enabled: true,
        entries: fullScan.externalEntries,
        scanState,
        scope: 'all',
        range: 'all'
      })
      expect(canonical(snapshotTavro)).toEqual(expected.snapshotTavro)
      expect(canonical(snapshotAll)).toEqual(expected.snapshotAll)
    } finally {
      if (prevTz === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = prevTz
      }
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('isolates corrupted databases, mixes cached/uncached frames across 600+ candidates, and reads WAL updates', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-agy-rust-edge-'))
    try {
      const conv = join(dir, 'conversations')
      await mkdir(conv, { recursive: true })

      // Large DB with 600 steps to exercise multi-frame cachedDbCandidates streaming (> 512/frame)
      const largePath = join(conv, 'large.db')
      const largeDb = new Database(largePath)
      largeDb.exec('PRAGMA journal_mode = WAL; CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      const insertLarge = largeDb.prepare('INSERT INTO steps VALUES (?, ?)')
      const tsSec = Math.floor(Date.parse('2026-12-06T12:00:00Z') / 1000)
      const tsMsg = fieldVarint(1, tsSec)
      for (let i = 0; i < 600; i++) {
        const usage = concatBytes(fieldVarint(1, 1026), fieldVarint(2, 10 + i), fieldVarint(3, 5))
        insertLarge.run(i, concatBytes(fieldBytes(8, tsMsg), fieldBytes(9, usage)))
      }

      // Corrupted protobuf DB
      const badPath = join(conv, 'corrupt.db')
      const badDb = new Database(badPath)
      badDb.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      badDb.prepare('INSERT INTO steps VALUES (0, ?)').run(Uint8Array.from([0x80]))
      badDb.close()

      const cache = makeAntigravityUsageCache()
      const first = await readAntigravityUsage([conv], 0, cache)
      expect(first.errors).toEqual([badPath])
      expect(first.files).toHaveLength(1)
      expect(first.files[0]!.records).toHaveLength(600)

      // Add a second valid DB so large.db is sent as multi-frame cachedDbCandidates while extra.db is readDb
      const extraPath = join(conv, 'extra.db')
      const extraDb = new Database(extraPath)
      extraDb.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      extraDb
        .prepare('INSERT INTO steps VALUES (0, ?)')
        .run(
          concatBytes(
            fieldBytes(8, tsMsg),
            fieldBytes(9, concatBytes(fieldVarint(1, 1026), fieldVarint(2, 50), fieldVarint(3, 10)))
          )
        )
      extraDb.close()

      const second = await readAntigravityUsage([conv], 0, cache)
      expect(second.errors).toEqual([badPath])
      expect(second.files.reduce((sum, f) => sum + f.records.length, 0)).toBe(601)

      // Concurrent WAL write observed on next scan
      insertLarge.run(
        600,
        concatBytes(
          fieldBytes(8, tsMsg),
          fieldBytes(9, concatBytes(fieldVarint(1, 1026), fieldVarint(2, 99), fieldVarint(3, 11)))
        )
      )
      largeDb.close()
      const third = await readAntigravityUsage([conv], 0, cache)
      expect(third.files.reduce((sum, f) => sum + f.records.length, 0)).toBe(602)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects on aborted signal and missing Rust runtime without silent TS fallback', async () => {
    const controller = new AbortController()
    controller.abort(new Error('cancelled'))
    await expect(
      resolveAntigravityDatabasesWithRust(
        [
          {
            kind: 'read',
            index: 0,
            root: '/r',
            path: '/r/a.db',
            sessionId: 'a',
            fallbackTimestamp: 1000,
            returnCacheData: false
          }
        ],
        { signal: controller.signal }
      )
    ).rejects.toThrow('cancelled')

    await expect(
      scanAntigravityJournalWithRust('/nonexistent.db', new Map(), {
        executable: '/nonexistent/tavro-rust-binary'
      })
    ).rejects.toThrow()
  })

  it('rejects partial compact output on protocol failure or cancellation and reaps the real child', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-agy-rust-partial-'))
    const dbPath = join(dir, 'partial.db')
    const db = new Database(dbPath)
    try {
      db.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      db.prepare('INSERT INTO steps VALUES (0, ?)').run(
        fieldBytes(9, concatBytes(fieldVarint(1, 1026), fieldVarint(2, 10)))
      )
    } finally {
      db.close()
    }
    try {
      for (const cancel of [false, true]) {
        let child: ChildProcessWithoutNullStreams | undefined
        let firstOutput: Promise<unknown[]> | undefined
        const proc = createRustUsageProcess<AntigravityExternalRustResult>({
          args: () => ['antigravity-usage'],
          label: 'Rust Antigravity usage',
          emptyResult: () => ({ readResults: [], files: [] }),
          decode: parseAntigravityExternalResponse,
          spawnProcess: (spec) => {
            child = spawnProcess(spec)
            if (cancel) {
              firstOutput = once(child.stdout, 'data')
            }
            return child
          }
        })
        try {
          await proc.write('{"op":"externalStart","encoding":"compact-v1"}\n')
          await proc.write(
            `${JSON.stringify({
              op: 'readDb',
              index: 0,
              root: dir,
              path: dbPath,
              sessionId: 's'.repeat(128 * 1024),
              fallbackTimestamp: 1000,
              returnCacheData: true
            })}\n`
          )
          if (!cancel) {
            await proc.write('{"op":"journalStart","dbPath":"ignored"}\n')
          }
          const rejected = expect(proc.finalize()).rejects.toThrow(
            cancel ? 'aborted' : 'Unexpected JournalStart'
          )
          if (cancel) {
            const output = await firstOutput!
            const chunk: unknown = output[0]
            if (!Buffer.isBuffer(chunk)) {
              throw new Error('Expected compact output bytes from the real runtime')
            }
            expect(chunk.toString('utf8')).toContain('"encoding":"compact-v1"')
            await proc.abort()
          }
          await rejected
          expect(child!.exitCode !== null || child!.signalCode !== null).toBe(true)
        } finally {
          await proc.abort()
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

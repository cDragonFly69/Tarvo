import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { bundleAntigravity, canonical, root } from './antigravity-usage-bundle.mjs'

function encodeVarint(value) {
  let n = BigInt(value)
  const out = []
  while (n >= 0x80n) {
    out.push(Number((n & 0x7fn) | 0x80n))
    n >>= 7n
  }
  out.push(Number(n))
  return out
}

function fieldVarint(fieldNumber, value) {
  return Uint8Array.from([
    ...encodeVarint((BigInt(fieldNumber) << 3n) | 0n),
    ...encodeVarint(value)
  ])
}

function fieldBytes(fieldNumber, payload) {
  const header = encodeVarint((BigInt(fieldNumber) << 3n) | 2n)
  const length = encodeVarint(payload.length)
  const out = new Uint8Array(header.length + length.length + payload.length)
  out.set(header, 0)
  out.set(length, header.length)
  out.set(payload, header.length + length.length)
  return out
}

function fieldFixed64(fieldNumber) {
  const header = encodeVarint((BigInt(fieldNumber) << 3n) | 1n)
  return Uint8Array.from([...header, 1, 2, 3, 4, 5, 6, 7, 8])
}

function fieldFixed32(fieldNumber) {
  const header = encodeVarint((BigInt(fieldNumber) << 3n) | 5n)
  return Uint8Array.from([...header, 1, 2, 3, 4])
}

function encodeString(fieldNumber, value) {
  return fieldBytes(fieldNumber, new TextEncoder().encode(value))
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64')
}

const temporary = mkdtempSync(join(tmpdir(), 'tavro-antigravity-capture-'))
try {
  process.env.TZ = 'UTC'
  const bundlePath = join(temporary, 'baseline.cjs')
  const sourceHashes = await bundleAntigravity(bundlePath, true)
  const baseline = await import(pathToFileURL(bundlePath).href)

  const tsSec1 = Math.floor(Date.parse('2026-12-06T12:00:00Z') / 1000)
  const tsSec2 = Math.floor(Date.parse('2026-12-06T13:30:00Z') / 1000)
  const trajSec = Math.floor(Date.parse('2026-12-06T11:00:00Z') / 1000)
  const fallbackMs = Date.parse('2026-12-06T10:00:00Z')

  // Case 1: step + generation + retries + trajectory + wire skipping + model normalization
  const tsMsg1 = concatBytes(fieldVarint(1, tsSec1), fieldVarint(2, 500_000_000))
  const tsMsg2 = concatBytes(fieldVarint(1, tsSec2), fieldVarint(2, 250_000_000))
  const trajBlob = fieldBytes(2, fieldVarint(1, trajSec))

  const genUsage1 = concatBytes(
    fieldVarint(1, 9001),
    fieldVarint(2, 200),
    fieldVarint(3, 50),
    fieldVarint(4, 25),
    fieldVarint(5, 100),
    fieldVarint(9, 40),
    fieldVarint(10, 30), // 40+30=70 > 50 => outputTokens=70, reasoning=40
    encodeString(11, 'req-shared-1'),
    encodeString(12, 'alt-key-1')
  )
  const genRetryUsage = concatBytes(
    fieldVarint(1, 9001),
    fieldVarint(2, 10),
    fieldVarint(3, 5),
    encodeString(7, 'retry-key-1')
  )
  const genInner1 = concatBytes(
    fieldVarint(3, 9001),
    fieldBytes(4, genUsage1),
    fieldBytes(9, fieldBytes(4, tsMsg1)),
    fieldBytes(17, fieldBytes(2, genRetryUsage)),
    encodeString(19, 'Claude 4.6 Sonnet (Thinking)'),
    encodeString(21, 'model_internal_placeholder'),
    fieldFixed64(99),
    fieldFixed32(100)
  )
  const genBlob1 = fieldBytes(1, genInner1)

  const zeroUsage = concatBytes(fieldVarint(1, 9001), fieldVarint(2, 0), fieldVarint(3, 0))
  const genBlobZero = fieldBytes(
    1,
    concatBytes(fieldVarint(3, 9001), fieldBytes(4, zeroUsage), encodeString(19, 'gemini-3.1-pro'))
  )

  const stepUsage1 = concatBytes(
    fieldVarint(1, 9001),
    fieldVarint(2, 240), // higher than gen's 200
    fieldVarint(3, 60),
    fieldVarint(5, 80),
    encodeString(11, 'req-shared-1') // dedupes with genUsage1!
  )
  const stepRetryUsage = concatBytes(
    fieldVarint(1, 1537), // gemini-pro-orchestrator-neon -> rateModel gemini-4-neon
    fieldVarint(2, 120),
    fieldVarint(3, 35),
    fieldVarint(9, 12),
    encodeString(12, 'step-retry-1')
  )
  const stepBlob1 = concatBytes(
    fieldBytes(1, tsMsg2), // field 8 absent, falls back to field 1
    fieldBytes(9, stepUsage1),
    fieldBytes(28, fieldBytes(2, stepRetryUsage)),
    fieldBytes(24, concatBytes(fieldVarint(1, 9001), encodeString(8, 'model_ignored')))
  )
  // Step with no timestamp -> inherits trajectoryTimestamp
  const stepBlobNoTs = concatBytes(
    fieldBytes(
      9,
      concatBytes(
        fieldVarint(1, 9999), // unknown model ID -> antigravity-model-9999 (unpriced)
        fieldVarint(2, 77),
        fieldVarint(3, 11)
      )
    )
  )

  const db1Path = join(temporary, 'convA', 'session-alpha.db')
  mkdirSync(join(temporary, 'convA'), { recursive: true })
  const db1 = new DatabaseSync(db1Path)
  db1.exec(`
    CREATE TABLE gen_metadata(idx INTEGER, data BLOB);
    CREATE TABLE steps(idx INTEGER, metadata BLOB);
    CREATE TABLE trajectory_metadata_blob(data BLOB);
  `)
  // Insert out-of-order idx to verify idx sorting
  db1.prepare('INSERT INTO gen_metadata VALUES (?, ?)').run(2, genBlobZero)
  db1.prepare('INSERT INTO gen_metadata VALUES (?, ?)').run(1, genBlob1)
  db1.prepare('INSERT INTO trajectory_metadata_blob VALUES (?)').run(trajBlob)
  db1.prepare('INSERT INTO steps VALUES (?, ?)').run(5, null) // NULL metadata skipped
  db1.prepare('INSERT INTO steps VALUES (?, ?)').run(3, stepBlobNoTs)
  db1.prepare('INSERT INTO steps VALUES (?, ?)').run(1, stepBlob1)
  db1.close()

  // Case 2: Cross-DB model learning, conflict nullification, compatible rate-model learning, transitive dedupe
  const db2Path = join(temporary, 'convB', 'session-beta.db')
  mkdirSync(join(temporary, 'convB'), { recursive: true })
  const db2 = new DatabaseSync(db2Path)
  db2.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
  // Transitive dedupe: links alt-key-1 (from db1) and transitive-key-2
  const stepCross = concatBytes(
    fieldBytes(8, tsMsg1),
    fieldBytes(
      9,
      concatBytes(
        fieldVarint(1, 9001), // learned from db1!
        fieldVarint(2, 180),
        fieldVarint(3, 95),
        encodeString(12, 'alt-key-1'),
        encodeString(7, 'transitive-key-2')
      )
    )
  )
  // Learns 9002 -> gemini-3.1-pro, 9003 -> gemini-3.6-flash-high
  const stepLearn1 = concatBytes(
    fieldBytes(24, concatBytes(fieldVarint(1, 9002), encodeString(12, 'Gemini 3.1 Pro (High)'))),
    fieldBytes(9, concatBytes(fieldVarint(1, 9002), fieldVarint(2, 15), fieldVarint(3, 5)))
  )
  const stepLearn2 = concatBytes(
    fieldBytes(24, concatBytes(fieldVarint(1, 9003), encodeString(12, 'gemini-3.6-flash-high'))),
    fieldBytes(9, concatBytes(fieldVarint(1, 9003), fieldVarint(2, 20), fieldVarint(3, 10)))
  )
  db2.prepare('INSERT INTO steps VALUES (?, ?)').run(0, stepCross)
  db2.prepare('INSERT INTO steps VALUES (?, ?)').run(1, stepLearn1)
  db2.prepare('INSERT INTO steps VALUES (?, ?)').run(2, stepLearn2)
  db2.close()

  // DB3: conflicts on 9002 (claude-opus-4-6), compatible on 9003 (gemini-3.6-flash-low), plus modelId=0 unknown
  const db3Path = join(temporary, 'convB', 'session-gamma.db')
  const db3 = new DatabaseSync(db3Path)
  db3.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
  const stepConflict = concatBytes(
    fieldBytes(24, concatBytes(fieldVarint(1, 9002), encodeString(12, 'claude-opus-4-6'))),
    fieldBytes(9, concatBytes(fieldVarint(1, 9002), fieldVarint(2, 30), fieldVarint(3, 10)))
  )
  const stepCompat = concatBytes(
    fieldBytes(24, concatBytes(fieldVarint(1, 9003), encodeString(12, 'gemini-3.6-flash-low'))),
    fieldBytes(9, concatBytes(fieldVarint(1, 9003), fieldVarint(2, 25), fieldVarint(3, 8)))
  )
  const stepUnknownZero = concatBytes(
    fieldBytes(
      9,
      concatBytes(
        fieldVarint(2, 42),
        fieldVarint(3, 7),
        encodeString(7, 'transitive-key-2') // merges transitively with db1+db2!
      )
    )
  )
  const stepModelIdZero = concatBytes(
    fieldBytes(9, concatBytes(fieldVarint(2, 11), fieldVarint(3, 3)))
  )
  db3.prepare('INSERT INTO steps VALUES (?, ?)').run(0, stepConflict)
  db3.prepare('INSERT INTO steps VALUES (?, ?)').run(1, stepCompat)
  db3.prepare('INSERT INTO steps VALUES (?, ?)').run(2, stepUnknownZero)
  db3.prepare('INSERT INTO steps VALUES (?, ?)').run(3, stepModelIdZero)
  db3.close()

  // DB4: No usage tables -> returns null
  const db4Path = join(temporary, 'convB', 'session-empty.db')
  const db4 = new DatabaseSync(db4Path)
  db4.exec('CREATE TABLE unrelated(id INTEGER);')
  db4.close()

  const fallbackDate = new Date(fallbackMs)
  for (const p of [db1Path, db2Path, db3Path, db4Path]) {
    utimesSync(p, fallbackDate, fallbackDate)
  }

  // Capture readAntigravityDatabase per-DB outputs
  const db1Data = baseline.readAntigravityDatabase(db1Path, 'session-alpha', fallbackMs)
  const db2Data = baseline.readAntigravityDatabase(db2Path, 'session-beta', fallbackMs)
  const db3Data = baseline.readAntigravityDatabase(db3Path, 'session-gamma', fallbackMs)
  const db4Data = baseline.readAntigravityDatabase(db4Path, 'session-empty', fallbackMs)

  // Capture readAntigravityUsage merged output
  const cache = baseline.makeAntigravityUsageCache()
  const merged = await baseline.readAntigravityUsage(
    [join(temporary, 'convA'), join(temporary, 'convB')],
    0,
    cache
  )

  // Normalize paths in merged files to relative labels for deterministic fixture assertions
  const normalizePath = (p) => p.replaceAll(temporary, '<TMP>')
  const normalizedMergedFiles = merged.files.map((file) => ({
    root: normalizePath(file.root),
    path: normalizePath(file.path),
    records: file.records.map((r) => ({
      ...r,
      // fallback timestamps for db2/db3 depend on file mtime; capture them explicitly from db files
      timestampMs: r.timestampMs
    }))
  }))

  // Case 3: Journal database with revisions, missing usage, non-antigravity sessions, long UTF-16 model
  const journalDbPath = join(temporary, 'agent-session-domain.db')
  const jdb = new DatabaseSync(journalDbPath)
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

  const journalScanner = new baseline.AntigravityJournalUsageScan()
  const jdbRead = new DatabaseSync(journalDbPath, { readOnly: true })
  const journalScanResult = journalScanner.scan(jdbRead)
  jdbRead.close()

  // Also capture full AntigravityUsageScanner + snapshot outputs
  const scanner = new baseline.AntigravityUsageScanner(temporary, [
    join(temporary, 'convA'),
    join(temporary, 'convB')
  ])
  const fullScan = await scanner.scan()
  const snapshotTavro = baseline.buildAntigravityUsageSnapshot({
    enabled: true,
    entries: fullScan.journalEntries,
    scanState: {
      enabled: true,
      isScanning: false,
      lastScanStartedAt: 0,
      lastScanCompletedAt: 0,
      lastScanError: null,
      hasAnyAntigravityData: true
    },
    scope: 'tavro',
    range: 'all'
  })
  const snapshotAll = baseline.buildAntigravityUsageSnapshot({
    enabled: true,
    entries: fullScan.externalEntries,
    scanState: {
      enabled: true,
      isScanning: false,
      lastScanStartedAt: 0,
      lastScanCompletedAt: 0,
      lastScanError: null,
      hasAnyAntigravityData: true
    },
    scope: 'all',
    range: 'all'
  })

  const fixtureDoc = {
    schemaVersion: 1,
    capturedAt: '2026-12-09',
    sourceHashes,
    fallbackMs,
    externalBlobs: {
      db1: {
        genMetadata: [
          { idx: 2, dataBase64: toBase64(genBlobZero) },
          { idx: 1, dataBase64: toBase64(genBlob1) }
        ],
        trajectoryBlobs: [toBase64(trajBlob)],
        steps: [
          { idx: 5, dataBase64: null },
          { idx: 3, dataBase64: toBase64(stepBlobNoTs) },
          { idx: 1, dataBase64: toBase64(stepBlob1) }
        ]
      },
      db2: {
        steps: [
          { idx: 0, dataBase64: toBase64(stepCross) },
          { idx: 1, dataBase64: toBase64(stepLearn1) },
          { idx: 2, dataBase64: toBase64(stepLearn2) }
        ]
      },
      db3: {
        steps: [
          { idx: 0, dataBase64: toBase64(stepConflict) },
          { idx: 1, dataBase64: toBase64(stepCompat) },
          { idx: 2, dataBase64: toBase64(stepUnknownZero) },
          { idx: 3, dataBase64: toBase64(stepModelIdZero) }
        ]
      }
    },
    expected: {
      db1Data: canonical(db1Data),
      db2Data: canonical(db2Data),
      db3Data: canonical(db3Data),
      db4Data: canonical(db4Data),
      journalScanResult: canonical(journalScanResult),
      snapshotTavro: canonical(snapshotTavro),
      snapshotAll: canonical(snapshotAll),
      mergedFiles: canonical(normalizedMergedFiles)
    }
  }

  const outFile = join(
    root,
    'native/tavro-rust/crates/tavro-usage/tests/fixtures/antigravity-usage.json'
  )
  writeFileSync(outFile, `${JSON.stringify(fixtureDoc, null, 2)}\n`, 'utf8')
  console.log(`Captured Antigravity fixtures to ${outFile}`)
} finally {
  rmSync(temporary, { recursive: true, force: true })
}

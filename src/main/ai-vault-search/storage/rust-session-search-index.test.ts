import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { SessionFileCandidate } from '../../ai-vault/session-scanner-types'
import type {
  TranscriptMessage,
  TranscriptReadOutcome
} from '../../ai-vault/transcripts/session-transcript-consumers'
import Database from '../../sqlite/sync-database'
import { RustSessionSearchClient } from '../query/rust-session-search'
import { SessionSearchEngine } from '../query/session-search-engine-test-reference'
import { EMPTY_CONTENT_HASH, foldContentHash } from './session-search-content-hash'
import { identifierShadowText } from './session-search-identifier-split'
import { syntheticSession } from './session-search-index-test-fixture'
import { RustSessionSearchIndexClient } from './rust-session-search-index'
import { SessionSearchStore } from './session-search-store'

const RUST_BINARY = resolve(
  process.cwd(),
  'native/tavro-rust/target/release',
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

function makeCandidate(path: string, mtimeMs: number, sizeBytes: number): SessionFileCandidate {
  return {
    agent: 'codex',
    codexHome: null,
    file: {
      path,
      mtimeMs,
      modifiedAt: new Date(mtimeMs).toISOString(),
      sizeBytes,
      dev: 42,
      ino: 9001
    }
  }
}

function makeOutcome(
  path: string,
  sessionId: string,
  title: string,
  cwd: string,
  byteOffset: number,
  prefixHash?: string
): TranscriptReadOutcome {
  return {
    byteOffset,
    incomplete: false,
    ...(prefixHash !== undefined ? { prefixHash } : {}),
    session: syntheticSession({
      id: `codex:${sessionId}`,
      agent: 'codex',
      sessionId,
      filePath: path,
      codexHome: null,
      title,
      cwd,
      branch: 'main',
      createdAt: '2026-12-13T00:00:00.000Z',
      updatedAt: '2026-12-13T00:05:00.000Z',
      modifiedAt: '2026-12-13T00:05:00.000Z',
      messageCount: 2,
      resumeCommand: `codex resume ${sessionId}`
    })
  }
}

describe('RustSessionSearchIndexClient (4.2c.2 real binary E2E & TS equivalence)', () => {
  const tempDirs: string[] = []
  const clients: RustSessionSearchIndexClient[] = []
  const readers: RustSessionSearchClient[] = []

  afterEach(async () => {
    for (const c of clients.splice(0)) {
      await c.close()
    }
    for (const r of readers.splice(0)) {
      r.stop()
      await r.retired()
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('matches TS SessionSearchStore schema, content hash, identifier shadow text, and search results', async () => {
    expect(existsSync(RUST_BINARY)).toBe(true)
    const dir = mkdtempSync(join(tmpdir(), 'tavro-rust-idx-'))
    tempDirs.push(dir)

    const rustDbPath = join(dir, 'rust-index.sqlite')
    const tsDbPath = join(dir, 'ts-index.sqlite')

    const rustClient = new RustSessionSearchIndexClient({
      databasePath: rustDbPath,
      executable: RUST_BINARY
    })
    clients.push(rustClient)

    const cand = makeCandidate('/workspace/repo/s1.jsonl', 1_700_000_000_000, 600)
    const messages: TranscriptMessage[] = [
      {
        role: 'user',
        text: 'Debug getUserProfile_v2 in src/auth/tokenHandler.ts',
        timestamp: '2026-12-13T00:00:01.000Z'
      },
      {
        role: 'assistant',
        text: 'Patched OAuth2Client RefreshToken flow in tokenHandler.ts',
        timestamp: '2026-12-13T00:00:02.000Z'
      },
      {
        role: 'tool',
        text: 'tool output must be excluded from FTS',
        timestamp: null
      }
    ]
    const outcome = makeOutcome(
      cand.file.path,
      'sess-eq-1',
      'Auth token fix',
      '/Users/Dev/Repo/',
      600,
      'sha256-prefix-1'
    )

    // Write via Rust binary
    expect(await rustClient.beginWrite(1, cand, 'replace', 0)).toBe(true)
    const addRes = await rustClient.addMessages(1, messages)
    expect(addRes.accepted).toBe(true)
    const finRes = await rustClient.finishWrite(1, outcome)
    expect(finRes.accepted).toBe(true)
    expect(finRes.messagesDelta).toBe(2)

    // Write identical data via TS SessionSearchStore
    const tsStore = new SessionSearchStore(tsDbPath, (err) => {
      throw err
    })
    try {
      const w = tsStore.beginWrite(cand, 'replace', 0)
      expect(w).not.toBeNull()
      for (const m of messages) {
        w!.add(m)
      }
      expect(w!.commit(outcome)).toBe(true)
      tsStore.writeCommitted(cand)

      // Verify SQLite-level equivalence (content_hash, cwd_key, identifiers column)
      const rustDb = new Database(rustDbPath, { readonly: true })
      try {
        const rustSession = rustDb
          .prepare('SELECT content_hash, content_hash_count, cwd_key FROM sessions')
          .get() as { content_hash: string; content_hash_count: number; cwd_key: string }
        const tsSession = tsStore.connection
          .prepare('SELECT content_hash, content_hash_count, cwd_key FROM sessions')
          .get() as { content_hash: string; content_hash_count: number; cwd_key: string }
        expect(rustSession).toEqual(tsSession)
        expect(rustSession.content_hash).toBe(foldContentHash(EMPTY_CONTENT_HASH, messages).hash)

        const rustFts = rustDb
          .prepare('SELECT user_text, assistant_text, identifiers FROM messages_fts ORDER BY rowid')
          .all() as { user_text: string; assistant_text: string; identifiers: string }[]
        const tsFts = tsStore.connection
          .prepare('SELECT user_text, assistant_text, identifiers FROM messages_fts ORDER BY rowid')
          .all() as { user_text: string; assistant_text: string; identifiers: string }[]
        expect(rustFts).toEqual(tsFts)
        expect(rustFts[0]!.identifiers).toBe(identifierShadowText(messages[0]!.text))
        expect(rustFts[1]!.identifiers).toBe(identifierShadowText(messages[1]!.text))

        // Cross-verify: TS SessionSearchEngine AND RustSessionSearchClient (4.2c.1) both read Rust-written DB identically
        const tsEngineOnRustDb = new SessionSearchEngine(rustDb)
        const rustReader = new RustSessionSearchClient({
          databasePath: rustDbPath,
          executable: RUST_BINARY
        })
        readers.push(rustReader)

        const req = {
          query: 'tokenHandler',
          scope: 'all' as const,
          limit: 10
        }
        const tsResult = tsEngineOnRustDb.search(req)
        const rustResult = await rustReader.search(req)
        expect(rustResult.hits.map((h) => h.sessionId)).toEqual(['sess-eq-1'])
        expect(tsResult.hits.map((h) => h.sessionId)).toEqual(['sess-eq-1'])
      } finally {
        rustDb.close()
      }
    } finally {
      tsStore.close()
    }
  })

  it('enforces append offset checks, remove fencing, orphan draining, retention purge, and FTS5 compaction', async () => {
    expect(existsSync(RUST_BINARY)).toBe(true)
    const dir = mkdtempSync(join(tmpdir(), 'tavro-rust-compact-'))
    tempDirs.push(dir)
    const dbPath = join(dir, 'compact.sqlite')

    const client = new RustSessionSearchIndexClient({
      databasePath: dbPath,
      executable: RUST_BINARY
    })
    clients.push(client)

    const oldCand = makeCandidate('/tmp/old.jsonl', 1000, 120)
    const freshCand = makeCandidate('/tmp/fresh.jsonl', 9000, 200)

    expect(await client.beginWrite(1, oldCand, 'replace', 0)).toBe(true)
    await client.addMessages(1, [{ role: 'user', text: 'expired message alpha', timestamp: null }])
    expect(
      (await client.finishWrite(1, makeOutcome('/tmp/old.jsonl', 'old-1', 'Old', '/tmp', 120)))
        .accepted
    ).toBe(true)

    expect(await client.beginWrite(2, freshCand, 'replace', 0)).toBe(true)
    await client.addMessages(2, [{ role: 'user', text: 'fresh message beta', timestamp: null }])
    expect(
      (
        await client.finishWrite(
          2,
          makeOutcome('/tmp/fresh.jsonl', 'fresh-1', 'Fresh', '/tmp', 200, 'pref-fresh')
        )
      ).accepted
    ).toBe(true)

    // Wrong append offset rejected; matching offset accepted.
    expect(await client.beginWrite(3, freshCand, 'append', 99)).toBe(false)
    expect(await client.beginWrite(4, freshCand, 'append', 200)).toBe(true)
    await client.addMessages(4, [{ role: 'assistant', text: 'appended gamma', timestamp: null }])
    expect(
      (
        await client.finishWrite(
          4,
          makeOutcome('/tmp/fresh.jsonl', 'fresh-1', 'Fresh', '/tmp', 350, 'pref-fresh-2')
        )
      ).accepted
    ).toBe(true)

    expect(await client.resumableCursor(makeCandidate('/tmp/fresh.jsonl', 9000, 350))).toEqual({
      byteOffset: 350,
      prefixHash: 'pref-fresh-2'
    })

    // Retention purge removes expired file and drains its orphaned message.
    const purge = await client.purgeOlderThan(5000, true)
    expect(purge.expiredFilesRemoved).toBe(1)
    expect(purge.orphanedMessagesDeleted).toBe(1)

    // Compaction runs cleanly and completes.
    const compact = await client.compact()
    expect(compact.completed).toBe(true)
    expect(compact.steps).toBeGreaterThanOrEqual(1)

    // Active write is fenced by removeFile.
    expect(await client.beginWrite(5, freshCand, 'replace', 0)).toBe(true)
    const removed = await client.removeFile('/tmp/fresh.jsonl')
    expect(removed.removedMessages).toBe(2)
    const fenced = await client.finishWrite(
      5,
      makeOutcome('/tmp/fresh.jsonl', 'fresh-1', 'Resurrected', '/tmp', 350)
    )
    expect(fenced.accepted).toBe(false)

    const counts = await client.stateCounts()
    expect(counts.messages).toBe(0)
    expect(counts.current).toBe(0)
  })
})

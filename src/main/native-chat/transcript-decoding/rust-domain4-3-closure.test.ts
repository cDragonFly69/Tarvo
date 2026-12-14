import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import { RustSessionSearchClient } from '../../ai-vault-search/query/rust-session-search'
import { RustSessionSearchIndexClient } from '../../ai-vault-search/storage/rust-session-search-index'
import { syntheticSession } from '../../ai-vault-search/storage/session-search-index-test-fixture'
import { JOURNAL_RUNNING_PREVIEW_LIMITS } from '../agent-session-journal/item-lifecycle/journal-payload-bounds'
import { prepareAntigravityImport } from '../agent-session-journal/history-import/journal-antigravity-import'
import { createRustPiHistory } from '../agent-session-journal/history-import/rust-pi-history'
import { RustSessionJournalClient } from '../agent-session-journal/rust-session-journal'
import { createRustCodexHistory } from '../transcript-history/codex/rust-codex-history'
import { readHermesChatTranscriptViaRust } from '../transcript-history/hermes/rust-hermes-history'
import {
  readOpenCodeTranscriptPageViaRust,
  readOpenCodeTranscriptSignalViaRust
} from '../transcript-history/opencode/rust-opencode-history'
import { decodeTranscriptStream } from '../transcript-streaming/transcript-stream-lines'
import { streamAntigravityTranscriptViaRust } from './rust-antigravity-history'
import { streamClaudeTranscriptViaRust } from './rust-claude-history'
import { streamGrokTranscriptViaRust } from './rust-grok-history'
import { streamOmpTranscriptViaRust } from './rust-omp-history'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

describe('RUST-03 Domain 4.3 full 8-provider corrupt recovery, journal, FTS5 cross-platform & no-fallback', () => {
  it('recovers Pi and Codex transcripts with invalid UTF-8 physical byte offsets and truncated tails', async () => {
    const dir = await makeTempDir('tavro-d43-pi-codex-')

    const pi = createRustPiHistory()
    try {
      const piPath = join(dir, 'pi.jsonl')
      const piBuf = Buffer.concat([
        Buffer.from(
          '{"type":"session","version":3,"id":"pi-s1","timestamp":"2026-12-14T00:00:00Z"}\n'
        ),
        Buffer.from(
          '{"type":"message","id":"m1","timestamp":"2026-12-14T00:00:01Z","message":{"role":"user","content":"bad '
        ),
        Buffer.from([0xff, 0xfe]),
        Buffer.from('"}}\n'),
        Buffer.from('{"type":"message","id":"m2","broken":true')
      ])
      await writeFile(piPath, piBuf)
      const piRes: { fallbackId: string; lineIndex: number }[] = []
      let lineIndex = 0
      await decodeTranscriptStream(
        createReadStream(piPath, { highWaterMark: 5 }),
        piPath,
        0,
        (line, fallbackId) => {
          const idx = lineIndex++
          try {
            const parsed = JSON.parse(line) as { type?: string }
            if (parsed.type === 'session') {
              return null
            }
            pi.record(line, fallbackId, idx)
          } catch {
            // truncated/malformed tail ignored
          }
          return null
        },
        false,
        16 * 1024 * 1024
      )
      await pi.project((entry) => {
        piRes.push({ fallbackId: entry.fallbackId, lineIndex: entry.lineIndex })
      })
      expect(piRes).toHaveLength(1)
      expect(piRes[0].lineIndex).toBe(1)
    } finally {
      await pi.close()
    }

    const codex = createRustCodexHistory()
    try {
      const codexPath = join(dir, 'codex.jsonl')
      const line1 = Buffer.concat([
        Buffer.from(
          '{"timestamp":"2026-12-14T00:00:00Z","type":"event_msg","payload":{"type":"user_message","message":"hi '
        ),
        Buffer.from([0xe4, 0xb8]),
        Buffer.from('"}}\n')
      ])
      const line2 = Buffer.from(
        '{"timestamp":"2026-12-14T00:00:01Z","type":"event_msg","payload":{"type":"agent_message","message":"ok"}}\n'
      )
      await writeFile(codexPath, Buffer.concat([line1, line2, Buffer.from('{"truncated":')]))
      const events: number[] = []
      const header = await codex.inspectHeader(
        createReadStream(codexPath, { highWaterMark: 4 }),
        false
      )
      const res = await codex.streamSegment(
        {
          rolloutId: header.base?.thread_id ?? 'r1',
          paginated: false,
          startOrdinal: 0,
          endOrdinalExclusive: null,
          endByteOffset: header.base?.end_byte_offset ?? null,
          headerDigest: header.headerDigest,
          selected: true,
          mode: 'import'
        },
        createReadStream(codexPath, { highWaterMark: 4 }),
        (ev) => {
          events.push(ev.offset)
        }
      )
      await codex.finish()
      expect(events).toEqual([0, line1.length, line1.length + line2.length])
      expect(res).toBe(line1.length + line2.length + Buffer.from('{"truncated":').length)
    } finally {
      await codex.close()
    }
  })

  it('recovers Claude, OMP, Grok, and Antigravity JSONL streams with invalid UTF-8, broken/truncated lines, missing meta, and out-of-order timestamps', async () => {
    const dir = await makeTempDir('tavro-d43-jsonl-')

    // Claude
    const claudePath = join(dir, 'claude.jsonl')
    const c1 = Buffer.concat([
      Buffer.from('{"type":"user","message":{"role":"user","content":"u '),
      Buffer.from([0xff, 0xfe]),
      Buffer.from('"}}\n')
    ])
    const cBroken = Buffer.from('{"type":"assistant","bad":\n')
    const c2 = Buffer.from(
      '{"type":"assistant","uuid":"a1","timestamp":100,"message":{"role":"assistant","content":[{"type":"text","text":"older"}]}}\n'
    )
    const cTrunc = Buffer.from('{"type":"user","message":{"role":"user","content":"eof')
    await writeFile(claudePath, Buffer.concat([c1, cBroken, c2, cTrunc]))
    const claudeEvents: { offset: number; text?: string }[] = []
    const claudeBytes = await streamClaudeTranscriptViaRust(
      { filePath: claudePath, mode: 'chat', emitLine: false },
      createReadStream(claudePath, { highWaterMark: 3 }),
      (ev) => {
        const block = ev.message?.blocks[0]
        claudeEvents.push({
          offset: ev.offset,
          text: block && block.type === 'text' ? block.text : undefined
        })
      }
    )
    expect(claudeBytes).toBe(c1.length + cBroken.length + c2.length + cTrunc.length)
    expect(claudeEvents).toEqual([
      { offset: 0, text: 'u \uFFFD\uFFFD' },
      { offset: c1.length + cBroken.length, text: 'older' }
    ])

    // OMP
    const ompPath = join(dir, 'omp.jsonl')
    const o1 = Buffer.concat([
      Buffer.from(
        '{"type":"message","message":{"role":"user","content":[{"type":"text","text":"omp '
      ),
      Buffer.from([0xe4, 0xb8]),
      Buffer.from('"}]}}\n')
    ])
    const oBroken = Buffer.from('{corrupt}\n')
    const o2 = Buffer.from(
      '{"type":"message","timestamp":"bad-ts","message":{"role":"assistant","content":[{"type":"text","text":"ok"}]}}\n'
    )
    await writeFile(ompPath, Buffer.concat([o1, oBroken, o2, Buffer.from('{"type":"compaction"')]))
    const ompEvents: { offset: number; text?: string }[] = []
    await streamOmpTranscriptViaRust(
      { filePath: ompPath, emitLine: false },
      createReadStream(ompPath, { highWaterMark: 5 }),
      (ev) => {
        const block = ev.message?.blocks[0]
        ompEvents.push({
          offset: ev.offset,
          text: block && block.type === 'text' ? block.text : undefined
        })
      }
    )
    expect(ompEvents).toEqual([
      { offset: 0, text: 'omp \uFFFD' },
      { offset: o1.length + oBroken.length, text: 'ok' }
    ])

    // Grok
    const grokPath = join(dir, 'grok.jsonl')
    const g1 = Buffer.concat([
      Buffer.from('{"type":"user","timestamp":2000,"content":"g'),
      Buffer.from([0x80]),
      Buffer.from('"}\n')
    ])
    const g2 = Buffer.from('{"type":"assistant","id":"g2","timestamp":1000,"content":"earlier"}\n')
    await writeFile(
      grokPath,
      Buffer.concat([g1, Buffer.from('{"bad":\n'), g2, Buffer.from('{"type":"reasoning"')])
    )
    const grokEvents: { offset: number; text?: string }[] = []
    await streamGrokTranscriptViaRust(
      { filePath: grokPath, emitLine: false },
      createReadStream(grokPath, { highWaterMark: 4 }),
      (ev) => {
        const block = ev.message?.blocks[0]
        grokEvents.push({
          offset: ev.offset,
          text: block && block.type === 'text' ? block.text : undefined
        })
      }
    )
    expect(grokEvents).toEqual([
      { offset: 0, text: 'g\uFFFD' },
      { offset: g1.length + Buffer.from('{"bad":\n').length, text: 'earlier' }
    ])

    // Antigravity (via direct stream AND prepareAntigravityImport)
    const agDir = join(dir, 'ag-conv-1', '.system_generated', 'logs')
    await mkdir(agDir, { recursive: true })
    const agPath = join(agDir, 'transcript.jsonl')
    const ag1 = Buffer.concat([
      Buffer.from(
        '{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"<USER_REQUEST>unclosed '
      ),
      Buffer.from([0xc3, 0x28]),
      Buffer.from('"}\n')
    ])
    const ag2 = Buffer.from(
      '{"step_index":"1","source":"MODEL","type":"PLANNER_RESPONSE","content":"done"}\n'
    )
    await writeFile(
      agPath,
      Buffer.concat([ag1, Buffer.from('{"source":"MODEL"}\n'), ag2, Buffer.from('{"step_index":2')])
    )
    const agEvents: string[] = []
    await streamAntigravityTranscriptViaRust(
      { emitLine: false },
      createReadStream(agPath, { highWaterMark: 4 }),
      (ev) => {
        if (ev.recordId) {
          agEvents.push(ev.recordId)
        }
      }
    )
    expect(agEvents).toEqual(['step:0', 'step:1'])

    const imported = await prepareAntigravityImport(
      'ag-conv-1',
      { filePath: agPath },
      JOURNAL_RUNNING_PREVIEW_LIMITS,
      1024 * 1024
    )
    expect(imported.ok).toBe(true)
    if (imported.ok) {
      expect(imported.items).toHaveLength(2)
    }
  })

  it('recovers OpenCode and Hermes SQLite transcripts from invalid UTF-8 BLOBs, NULL timestamps, truncated JSON, and cycles', async () => {
    const dir = await makeTempDir('tavro-d43-sqlite-')

    // OpenCode
    const ocDbPath = join(dir, 'opencode.db')
    const ocDb = new Database(ocDbPath)
    try {
      ocDb.exec(`
        CREATE TABLE session (id TEXT PRIMARY KEY, directory BLOB);
        CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created, time_updated, data BLOB);
        CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_updated, data BLOB);
      `)
      ocDb
        .prepare('INSERT INTO session (id, directory) VALUES (?, ?)')
        .run('oc-1', Buffer.from([0x2f, 0x74, 0xff]))
      const badMsg = Buffer.concat([
        Buffer.from('{"role":"user","text":"hi '),
        Buffer.from([0xff, 0xfe]),
        Buffer.from('"}')
      ])
      ocDb
        .prepare(
          'INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)'
        )
        .run('m1', 'oc-1', 100.5, null, badMsg)
      ocDb
        .prepare(
          'INSERT INTO part (id, message_id, session_id, time_updated, data) VALUES (?, ?, ?, ?, ?)'
        )
        .run('p1', 'm1', 'oc-1', null, Buffer.from('{"type":"text","text":"recovered"}'))
      ocDb
        .prepare(
          'INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)'
        )
        .run('m2', 'oc-1', 50, 50, Buffer.from('{"role":"assistant"'))
    } finally {
      ocDb.close()
    }
    const signal = await readOpenCodeTranscriptSignalViaRust({
      dbPath: ocDbPath,
      sessionId: 'oc-1'
    })
    expect(signal?.messageCount).toBe(2)
    const page = await readOpenCodeTranscriptPageViaRust({
      dbPath: ocDbPath,
      sessionId: 'oc-1',
      limit: 10
    })
    expect(page?.items).toHaveLength(1)

    // Hermes
    const hermesDbPath = join(dir, 'hermes.db')
    const hermesDb = new Database(hermesDbPath)
    try {
      hermesDb.exec(`
        CREATE TABLE sessions (id TEXT PRIMARY KEY, parent_session_id TEXT, end_reason TEXT, started_at REAL);
        CREATE TABLE messages (
          id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content BLOB,
          reasoning BLOB, tool_calls TEXT, tool_call_id TEXT, timestamp REAL
        );
      `)
      hermesDb.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run('h1', 'h2', 'compression', 1)
      hermesDb.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run('h2', 'h1', 'compression', 2)
      hermesDb
        .prepare(
          'INSERT INTO messages (id, session_id, role, content, tool_calls, timestamp) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(
          1,
          'h1',
          'user',
          Buffer.concat([Buffer.from('ok '), Buffer.from([0xff])]),
          '{trunc',
          10
        )
    } finally {
      hermesDb.close()
    }
    const hermesMsgs = await readHermesChatTranscriptViaRust({
      dbPath: hermesDbPath,
      sessionId: 'h1'
    })
    expect(hermesMsgs).toHaveLength(1)
    expect(hermesMsgs?.[0].blocks[0]).toEqual({ type: 'text', text: 'ok \uFFFD' })
  })

  it('verifies journal power-loss cursor recovery, cross-platform WSL/Windows/macOS FTS5 paths, and mobile/remote pagination contracts', async () => {
    const dir = await makeTempDir('tavro-d43-journal-search-')

    // Journal incremental recovery & power-loss sequence gap
    const journalPath = join(dir, 'journal.db')
    const journal = new RustSessionJournalClient({ databasePath: journalPath })
    try {
      await journal.publishSessionEpoch('s1', 'ws1', 'context-v1:old')
      await journal.insertRowsBatch('s1', [
        {
          epoch: 'context-v1:old',
          seq: 1,
          ts: 99,
          savedAt: 99,
          rowJson: JSON.stringify({
            v: 2,
            kind: 'epoch',
            epoch: 'context-v1:old',
            seq: 1,
            fence: 1,
            ts: 99,
            reason: 'session_created',
            providerHandle: { provider: 'codex', threadId: 't-1' }
          })
        },
        {
          epoch: 'context-v1:old',
          seq: 2,
          ts: 100,
          savedAt: 100,
          rowJson: JSON.stringify({
            v: 2,
            kind: 'item',
            epoch: 'context-v1:old',
            seq: 2,
            fence: 1,
            ts: 100,
            itemId: 'i1',
            revision: 1,
            body: { kind: 'message', role: 'user', text: 'before crash' }
          })
        },
        {
          epoch: 'context-v1:old',
          seq: 4,
          ts: 102,
          savedAt: 102,
          rowJson: JSON.stringify({
            v: 2,
            kind: 'item',
            epoch: 'context-v1:old',
            seq: 4,
            fence: 1,
            ts: 102,
            itemId: 'i3',
            revision: 1,
            body: { kind: 'message', role: 'user', text: 'after gap' }
          })
        }
      ])
      const verification = await journal.verifyEpoch('s1')
      expect(verification.damage?.cause).toBe('sequence-gap')

      const resume = await journal.resolveResume(
        { epoch: 'context-v1:old', oldestSequence: 3, lastSequence: 3 },
        { epoch: 'context-v1:old', sequence: 1 }
      )
      expect(resume.ok).toBe(false)

      await journal.replaceEpoch(
        's1',
        'ws1',
        'context-v1:new',
        [
          {
            epoch: 'context-v1:new',
            seq: 1,
            ts: 200,
            savedAt: 200,
            rowJson: JSON.stringify({
              v: 2,
              kind: 'item',
              epoch: 'context-v1:new',
              seq: 1,
              fence: 1,
              ts: 200,
              itemId: 'i1',
              revision: 1,
              body: { kind: 'message', role: 'user', text: 'recovered' }
            })
          }
        ],
        true
      )
      const after = await journal.readRowsAfter('s1', 'context-v1:new', 0)
      expect(after).toHaveLength(1)
    } finally {
      await journal.close()
    }

    // Cross-platform WSL / Windows / macOS NFD-NFC index + remote/mobile search pagination & cursor rejection
    const searchDbPath = join(dir, 'search.db')
    const indexClient = new RustSessionSearchIndexClient({
      databasePath: searchDbPath,
      commitChars: 64
    })
    try {
      const writeSession = async (
        handle: number,
        sessionId: string,
        cwd: string,
        filePath: string,
        text: string
      ) => {
        const begun = await indexClient.beginWrite(
          handle,
          {
            agent: 'claude',
            codexHome: null,
            file: {
              path: filePath,
              mtimeMs: 1000 + handle,
              modifiedAt: '2026-12-14T00:00:00.000Z',
              sizeBytes: 100
            }
          },
          'replace',
          0
        )
        expect(begun).toBe(true)
        await indexClient.addMessages(
          handle,
          [{ role: 'user', text, timestamp: '2026-12-14T00:00:00.000Z' }],
          {
            sessionId,
            title: sessionId,
            cwd,
            createdAt: '2026-12-14T00:00:00.000Z',
            updatedAt: '2026-12-14T00:00:00.000Z'
          }
        )
        await indexClient.finishWrite(
          handle,
          {
            byteOffset: 100,
            incomplete: false,
            prefixHash: `h-${sessionId}`,
            session: syntheticSession({
              id: `claude:${sessionId}`,
              agent: 'claude',
              sessionId,
              filePath,
              codexHome: null,
              title: sessionId,
              cwd,
              branch: 'main',
              createdAt: '2026-12-14T00:00:00.000Z',
              updatedAt: '2026-12-14T00:00:00.000Z',
              modifiedAt: '2026-12-14T00:00:00.000Z',
              messageCount: 1,
              resumeCommand: `claude --resume ${sessionId}`
            })
          },
          undefined,
          true
        )
      }

      await writeSession(
        1,
        'wsl-sess',
        '\\\\wsl.localhost\\Ubuntu\\home\\Alice\\Repo',
        '\\\\wsl.localhost\\Ubuntu\\home\\Alice\\Repo\\s1.jsonl',
        'mobile sync token wsl'
      )
      await writeSession(
        2,
        'win-sess',
        'C:\\Users\\Alice\\Repo\\',
        'C:\\Users\\Alice\\Repo\\s2.jsonl',
        'mobile sync token windows'
      )
      await writeSession(
        3,
        'mac-sess',
        '/Users/alice/Cafe\u0301',
        '/Users/alice/Cafe\u0301/s3.jsonl',
        'mobile sync token macos'
      )
    } finally {
      await indexClient.close()
    }

    const searchClient = new RustSessionSearchClient({ databasePath: searchDbPath })
    try {
      const wslHit = await searchClient.search({
        query: 'mobile sync',
        limit: 10,
        filters: { scopePaths: ['\\\\wsl$\\UBUNTU\\home\\Alice\\Repo'] }
      })
      expect(wslHit.hits.map((h) => h.sessionId)).toEqual(['wsl-sess'])

      const winHit = await searchClient.search({
        query: 'mobile sync',
        limit: 10,
        filters: { scopePaths: ['c:/users/alice/repo'] }
      })
      expect(winHit.hits.map((h) => h.sessionId)).toEqual(['win-sess'])

      const macHit = await searchClient.search({
        query: 'mobile sync',
        limit: 10,
        filters: { scopePaths: ['/Users/alice/Caf\u00e9'] }
      })
      expect(macHit.hits.map((h) => h.sessionId)).toEqual(['mac-sess'])

      const page1 = await searchClient.search({ query: 'mobile sync', limit: 2 })
      expect(page1.hits).toHaveLength(2)
      expect(page1.page.cursor).toBeTruthy()
      const page2 = await searchClient.search({
        query: 'mobile sync',
        limit: 2,
        cursor: page1.page.cursor ?? undefined
      })
      expect(page2.hits).toHaveLength(1)

      await expect(
        searchClient.search({ query: 'mobile sync', limit: 2, cursor: 'ss2.!!!invalid!!!' })
      ).rejects.toThrow()
    } finally {
      await searchClient.retired()
    }
  })

  it('fails explicitly without fallback when TAVRO_RUST_RUNTIME_PATH is missing', async () => {
    const prev = process.env.TAVRO_RUST_RUNTIME_PATH
    process.env.TAVRO_RUST_RUNTIME_PATH = '/nonexistent/tavro-rust-missing-binary'
    try {
      await expect(
        streamClaudeTranscriptViaRust(
          { filePath: '/tmp/x.jsonl', mode: 'chat' },
          (async function* () {
            yield Buffer.from('{}\n')
          })(),
          () => {}
        )
      ).rejects.toThrow()
      await expect(
        streamOmpTranscriptViaRust(
          { filePath: '/tmp/x.jsonl' },
          (async function* () {
            yield Buffer.from('{}\n')
          })(),
          () => {}
        )
      ).rejects.toThrow()
      await expect(
        streamGrokTranscriptViaRust(
          { filePath: '/tmp/x.jsonl' },
          (async function* () {
            yield Buffer.from('{}\n')
          })(),
          () => {}
        )
      ).rejects.toThrow()
      await expect(
        streamAntigravityTranscriptViaRust(
          {},
          (async function* () {
            yield Buffer.from('{}\n')
          })(),
          () => {}
        )
      ).rejects.toThrow()
      await expect(
        readHermesChatTranscriptViaRust({ dbPath: '/tmp/h.db', sessionId: 's1' })
      ).rejects.toThrow()
      await expect(
        readOpenCodeTranscriptSignalViaRust({ dbPath: '/tmp/o.db', sessionId: 's1' })
      ).rejects.toThrow()
    } finally {
      if (prev === undefined) {
        delete process.env.TAVRO_RUST_RUNTIME_PATH
      } else {
        process.env.TAVRO_RUST_RUNTIME_PATH = prev
      }
    }
  })
})

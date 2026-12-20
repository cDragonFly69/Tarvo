import { afterEach, describe, expect, it } from 'vitest'
import { addSyntheticSession, markFork } from './session-search-engine-test-fixture'
import { SessionSearchEngine } from './session-search-engine-test-reference'
import { openSessionSearchIndexFile } from '../storage/session-search-index-test-fixture'
import { RustSessionSearchClient } from './rust-session-search'
import { SessionSearchReaders } from '../worker/session-search-readers'
import type { SessionSearchRequest } from './session-search-engine-types'

describe('rust-session-search real subprocess and SQLite FTS5 consistency', () => {
  const cleanups: (() => Promise<void>)[] = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!()
    }
  })

  it('matches TS SessionSearchEngine across phrase, scope, typo, fork, operator, and cursor pagination', async () => {
    const index = await openSessionSearchIndexFile('rust-session-search')
    cleanups.push(() => index.close())
    const engine = new SessionSearchEngine(index.db)

    addSyntheticSession(index.db, {
      id: 1,
      agent: 'claude',
      cwd: '/repo/alpha',
      updatedAt: '2026-09-01T00:00:00.000Z',
      text: 'configure database connection pool',
      toolText: 'hidden_tool_token',
      rows: 1
    })
    addSyntheticSession(index.db, {
      id: 2,
      agent: 'claude',
      cwd: '/repo/alpha',
      updatedAt: '2026-09-03T00:00:00.000Z',
      text: 'configure database connection pool',
      rows: 1
    })
    markFork(index.db, [1, 2], 'fork-hash-1')
    addSyntheticSession(index.db, {
      id: 3,
      agent: 'codex',
      cwd: '/repo/beta',
      updatedAt: '2026-09-02T00:00:00.000Z',
      text: 'investigate camelCaseIdentifier latency spike',
      toolText: 'tool_only_marker',
      rows: 1
    })

    const dbPath = index.path
    const client = new RustSessionSearchClient({ databasePath: dbPath })
    cleanups.push(() => client.retired())

    const queries: SessionSearchRequest[] = [
      { query: 'database pool', scope: 'all', limit: 10 },
      { query: 'tool_only_marker', scope: 'all', limit: 10 },
      { query: 'tool_only_marker', scope: 'conversation', limit: 10 },
      { query: 'databse', scope: 'conversation', limit: 10 },
      { query: 'camelCaseIdentifier', scope: 'all', limit: 10 },
      { query: 'repo:repo', scope: 'all', limit: 1, filters: { sort: 'newest' } },
      {
        query: 'database',
        scope: 'all',
        limit: 10,
        filters: { agents: ['claude'], scopePaths: ['/repo/alpha'] }
      }
    ]

    for (const req of queries) {
      const tsRes = engine.search(req)
      const rustRes = await client.search(req)
      expect(rustRes.hits.map((h) => h.sessionId)).toEqual(tsRes.hits.map((h) => h.sessionId))
      expect(rustRes.hits.map((h) => h.duplicateCount)).toEqual(
        tsRes.hits.map((h) => h.duplicateCount)
      )
      expect(rustRes.hits.map((h) => h.evidence?.snippet)).toEqual(
        tsRes.hits.map((h) => h.evidence?.snippet)
      )
      expect(rustRes.planner).toEqual(tsRes.planner)
      expect(rustRes.page.hasMore).toBe(tsRes.page.hasMore)
      expect(rustRes.truncated).toEqual(tsRes.truncated)
      expect(rustRes.generation).toBe(tsRes.generation)
    }

    // Verify cursor continuation via SessionSearchReaders (production host boundary)
    const readers = new SessionSearchReaders(dbPath, null)
    cleanups.push(() => readers.close())

    const page1 = await readers.query({
      query: 'repo:repo',
      scope: 'all',
      limit: 1,
      filters: { sort: 'newest' }
    })
    expect(page1.result.kind).toBe('results')
    if (page1.result.kind !== 'results') {
      throw new Error('expected results')
    }
    expect(page1.result.hits).toHaveLength(1)
    expect(page1.result.page.hasMore).toBe(true)

    const page2 = await readers.query({
      query: 'repo:repo',
      scope: 'all',
      limit: 1,
      cursor: page1.result.page.cursor!,
      filters: { sort: 'newest' }
    })
    expect(page2.result.kind).toBe('results')
    if (page2.result.kind !== 'results') {
      throw new Error('expected results')
    }
    expect(page2.result.hits).toHaveLength(1)
    expect(page2.result.hits[0]!.sessionId).not.toBe(page1.result.hits[0]!.sessionId)
    expect(page2.result.page.hasMore).toBe(false)

    // Verify malformed cursor & abort signal handling
    const malformed = await readers.query({ query: 'repo:repo', cursor: '' })
    expect(malformed.result).toEqual({ kind: 'malformed-cursor' })

    const controller = new AbortController()
    controller.abort()
    await expect(
      readers.query({ query: 'database' }, undefined, controller.signal)
    ).rejects.toThrow('Could not search sessions')
  })
})

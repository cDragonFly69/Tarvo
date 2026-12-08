import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { readClaudeUsageScanFile } from './transcript-record-parser'
import { projectClaudeUsageScanFile } from './transcript-usage-projection'
import { hasClaudeUsageResumeProjection } from './transcript-resume-projection'
import { buildWorktreeLookup } from './worktree-attribution'
import type { ClaudeUsagePersistedFile } from './types'

const timestamp = '2026-12-07T00:00:00.000Z'
function row(input: number, read = 0, write = 0, ttl = 0): string {
  return JSON.stringify({
    type: 'assistant',
    sessionId: 'session',
    timestamp,
    requestId: 'request',
    message: {
      id: 'message',
      model: 'claude-sonnet-4-5',
      usage: {
        input_tokens: input,
        output_tokens: 10,
        cache_read_input_tokens: read,
        cache_creation_input_tokens: write,
        cache_creation: { ephemeral_1h_input_tokens: ttl }
      }
    }
  })
}

test('Rust file projections match frozen production output across raw records and incremental corrections', async () => {
  const fixtures = JSON.parse(
    await readFile(
      'native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-projection.json',
      'utf8'
    )
  )
  const directory = await mkdtemp(join(tmpdir(), 'tavro-claude-fixed-'))
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-08T00:00:00Z'))
  vi.stubEnv('TZ', 'UTC')
  try {
    for (const fixture of fixtures.cases) {
      const path = join(directory, 'fallback.jsonl')
      await writeFile(path, '')
      const lookup = await buildWorktreeLookup(fixture.worktrees)
      let previous: ClaudeUsagePersistedFile | undefined
      for (const [index, segment] of fixture.segments.entries()) {
        await appendFile(path, segment)
        const read = await readClaudeUsageScanFile(path, previous?.parseResumeState)
        previous = await projectClaudeUsageScanFile(
          read,
          lookup,
          (key) => !fixture.rejected.includes(key),
          previous
        )
        const state = previous.parseResumeState
        expect(
          {
            sessions: previous.sessions,
            dailyAggregates: previous.dailyAggregates,
            ownedDedupeKeys: previous.ownedDedupeKeys,
            hasDeferredClaims: previous.hasDeferredClaims,
            projectionVersion: previous.projectionVersion,
            checkpoint: state && {
              ownedTokenMaxima: state.ownedTokenMaxima,
              projections: state.projections,
              encounterOrder: state.encounterOrder
            }
          },
          fixture.name
        ).toEqual(fixture.expected[index])
        if (state) {
          expect(hasClaudeUsageResumeProjection(previous)).toBe(true)
        }
      }
    }
  } finally {
    now.mockRestore()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  }
})

test('cross-batch maxima and resumed TTL/long-context correction preserve ownership and integrity', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-claude-maxima-'))
  const path = join(directory, 'session.jsonl')
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-08T00:00:00Z'))
  const project = (
    read: Awaited<ReturnType<typeof readClaudeUsageScanFile>>,
    previous?: Awaited<ReturnType<typeof projectClaudeUsageScanFile>>
  ) => projectClaudeUsageScanFile(read, new Map(), () => true, previous)
  try {
    await writeFile(
      path,
      `${[
        row(199000, 0, 20, 25),
        ...Array.from({ length: 2050 }, () => '{"type":"user"}'),
        row(198000, 0, 30, 5)
      ].join('\n')}\n`
    )
    const firstRead = await readClaudeUsageScanFile(path)
    const first = await project(firstRead)
    expect(first.sessions[0]).toMatchObject({
      turnCount: 1,
      totalInputTokens: 199000,
      totalCacheWriteTokens: 30,
      totalCacheWrite1hTokens: 20
    })
    await appendFile(path, `${row(210000, 4, 40, 35)}\n`)
    const resumedRead = await readClaudeUsageScanFile(path, first.parseResumeState)
    expect(resumedRead.resumed).toBe(true)
    const resumed = await project(resumedRead, first)
    const full = await project(await readClaudeUsageScanFile(path))
    expect(resumed).toEqual(full)
    expect(resumed.sessions[0]).toMatchObject({
      turnCount: 1,
      totalInputTokens: 210000,
      totalCacheReadTokens: 4,
      totalCacheWriteTokens: 40,
      totalCacheWrite1hTokens: 35
    })
    expect(resumed.dailyAggregates[0]).toMatchObject({
      zeroCacheReadTurnCount: 0,
      longContext: {
        inputTokens: 210000,
        cacheReadTokens: 4,
        cacheWriteTokens: 40,
        cacheWrite1hTokens: 35
      }
    })
    expect(first.sessions[0].totalInputTokens).toBe(199000)
    expect(hasClaudeUsageResumeProjection(resumed)).toBe(true)
    const fork = join(directory, 'fork.jsonl')
    await writeFile(fork, `${row(210000).replace('"sessionId":"session"', '"sessionId":"fork"')}\n`)
    const copied = await projectClaudeUsageScanFile(
      await readClaudeUsageScanFile(fork),
      new Map(),
      () => false
    )
    expect(copied.sessions).toEqual([])
    expect(copied.hasDeferredClaims).toBe(true)
  } finally {
    now.mockRestore()
    await rm(directory, { recursive: true, force: true })
  }
})

test('tail completion and prefix replacement re-read safely; typed corruption and oversized lines fail', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-claude-tails-'))
  const path = join(directory, 'session.jsonl')
  try {
    const prefix = `${JSON.stringify({ type: 'user', padding: 'x'.repeat(20000) })}\n`
    await writeFile(path, `${prefix}${row(10)}\n{"type":"assistant"`)
    const first = await projectClaudeUsageScanFile(
      await readClaudeUsageScanFile(path),
      new Map(),
      () => true
    )
    expect(first.parseResumeState).not.toBeNull()
    await appendFile(path, `${row(20).slice('{"type":"assistant"'.length)}\n`)
    const resumed = await readClaudeUsageScanFile(path, first.parseResumeState)
    expect(resumed.resumed).toBe(true)
    expect(
      (await projectClaudeUsageScanFile(resumed, new Map(), () => true, first)).sessions[0]
        .totalInputTokens
    ).toBe(20)
    await writeFile(path, `${prefix.replace('xxx', 'yyy')}${row(30)}\n${row(40)}\n`)
    const replaced = await readClaudeUsageScanFile(path, first.parseResumeState)
    expect(replaced.resumed).toBe(false)
    await replaced.projection.abort()
    await writeFile(path, `${row(10).replace('"input_tokens":10', '"input_tokens":"10"')}\n`)
    await expect(readClaudeUsageScanFile(path)).rejects.toThrow('finite number')
    await writeFile(path, 'x'.repeat(8 * 1024 * 1024 + 1))
    await expect(readClaudeUsageScanFile(path)).rejects.toThrow('8 MiB')
    await writeFile(path, '')
    expect(
      (await projectClaudeUsageScanFile(await readClaudeUsageScanFile(path), new Map(), () => true))
        .sessions
    ).toEqual([])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

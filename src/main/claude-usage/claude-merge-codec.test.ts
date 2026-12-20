import { expect, it } from 'vitest'
import { ClaudeMergeFrames } from './claude-merge-frames'
import { decodeRustClaudeRollups } from './rust-claude-rollup-output'
import { mergeClaudeUsageFiles } from './usage-aggregation'
import { runClaudeRollups } from './rust-claude-rollups'
import type { ClaudeUsageSession } from './types'

function session(): ClaudeUsageSession {
  return {
    sessionId: '会话😀',
    firstTimestamp: '2026-12-07T00:00:00Z',
    lastTimestamp: '2026-12-07T00:00:00Z',
    model: null,
    lastCwd: null,
    lastGitBranch: null,
    primaryWorktreeId: null,
    primaryRepoId: null,
    turnCount: 4294967297,
    totalInputTokens: 1.5,
    totalOutputTokens: 0.25,
    totalCacheReadTokens: 0,
    totalCacheWriteTokens: 4,
    totalCacheWrite1hTokens: 0.5,
    locationBreakdown: [
      {
        locationKey: 'p',
        projectLabel: '项目😀'.repeat(12000),
        repoId: null,
        worktreeId: null,
        turnCount: 1,
        inputTokens: 1.5,
        outputTokens: 0.25,
        cacheReadTokens: 0,
        cacheWriteTokens: 4,
        cacheWrite1hTokens: 0.5,
        longContext: {
          inputTokens: 0.5,
          outputTokens: 0.25,
          cacheReadTokens: 0,
          cacheWriteTokens: 2,
          cacheWrite1hTokens: 0.25
        }
      }
    ]
  }
}

it('preserves wide counts, UTF-8 across blocks, changing text references and token vectors', async () => {
  const original = session()
  const result = await mergeClaudeUsageFiles([
    {
      sessions: Array.from({ length: 16386 }, (_, index) => ({
        ...original,
        lastGitBranch: `分支-${index}`
      })),
      dailyAggregates: []
    }
  ])
  expect(result.sessions).toHaveLength(1)
  expect(result.sessions[0]).toEqual({
    ...original,
    lastGitBranch: '分支-0',
    turnCount: 70377334128642,
    totalInputTokens: 24579,
    totalOutputTokens: 4096.5,
    totalCacheReadTokens: 0,
    totalCacheWriteTokens: 65544,
    totalCacheWrite1hTokens: 8193,
    locationBreakdown: [
      {
        ...original.locationBreakdown[0],
        turnCount: 16386,
        inputTokens: 24579,
        outputTokens: 4096.5,
        cacheReadTokens: 0,
        cacheWriteTokens: 65544,
        cacheWrite1hTokens: 8193,
        longContext: {
          inputTokens: 8193,
          outputTokens: 4096.5,
          cacheReadTokens: 0,
          cacheWriteTokens: 32772,
          cacheWrite1hTokens: 4096.5
        }
      }
    ]
  })
  expect(original.locationBreakdown[0].inputTokens).toBe(1.5)
})

it('preserves exact u32, large integer, fractional tokens and timestamp transitions across files', async () => {
  const s1: ClaudeUsageSession = {
    sessionId: 's-ascii',
    firstTimestamp: '2026-12-07T01:00:00Z',
    lastTimestamp: '2026-12-07T01:00:00Z',
    model: 'claude-sonnet-4-5',
    lastCwd: '/repo',
    lastGitBranch: 'main',
    primaryWorktreeId: null,
    primaryRepoId: null,
    turnCount: 2,
    totalInputTokens: 100,
    totalOutputTokens: 20,
    totalCacheReadTokens: 0,
    totalCacheWriteTokens: 5,
    totalCacheWrite1hTokens: 1,
    locationBreakdown: [
      {
        locationKey: 'p0',
        projectLabel: 'Project 0',
        repoId: null,
        worktreeId: null,
        turnCount: 2,
        inputTokens: 100,
        outputTokens: 20,
        cacheReadTokens: 0,
        cacheWriteTokens: 5,
        cacheWrite1hTokens: 1
      }
    ]
  }
  const s2: ClaudeUsageSession = {
    ...s1,
    firstTimestamp: '2026-12-07T00:00:00Z',
    lastTimestamp: '2026-12-07T02:00:00Z',
    model: 'claude-sonnet-4-6',
    lastGitBranch: 'feat',
    turnCount: 1,
    totalInputTokens: 4294967296.5,
    totalOutputTokens: 10,
    totalCacheReadTokens: 0,
    totalCacheWriteTokens: 0,
    totalCacheWrite1hTokens: 0,
    locationBreakdown: [
      {
        ...s1.locationBreakdown[0],
        turnCount: 1,
        inputTokens: 4294967296.5,
        outputTokens: 10,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        cacheWrite1hTokens: 0
      }
    ]
  }
  const result = await mergeClaudeUsageFiles([
    { sessions: [s1], dailyAggregates: [] },
    { sessions: [s2], dailyAggregates: [] }
  ])
  expect(result.sessions).toHaveLength(1)
  expect(result.sessions[0]).toMatchObject({
    sessionId: 's-ascii',
    firstTimestamp: '2026-12-07T00:00:00Z',
    lastTimestamp: '2026-12-07T02:00:00Z',
    model: 'claude-sonnet-4-6',
    lastGitBranch: 'feat',
    turnCount: 3,
    totalInputTokens: 4294967396.5,
    totalOutputTokens: 30
  })
})

it('rejects unfinished input and unpaired UTF-16 without a partial merge', async () => {
  const encoder = new ClaudeMergeFrames()
  encoder.session(session())
  const bytes = Buffer.concat([...encoder.finish()])
  await expect(runClaudeRollups([bytes.subarray(0, -1)], 'sessions', true)).rejects.toThrow(
    /truncated/
  )
  await expect(
    runClaudeRollups([Buffer.concat([bytes, Buffer.from([0])])], 'sessions', true)
  ).rejects.toThrow(/terminator/)
  const invalid = session()
  invalid.sessionId = '\ud800'
  await expect(
    mergeClaudeUsageFiles([{ sessions: [invalid], dailyAggregates: [] }])
  ).rejects.toThrow(/surrogate/)
})

function output(): Buffer {
  const texts = Buffer.from('["s","t","p","项目"]')
  const header = Buffer.alloc(8)
  header.write('TCO\x01', 'binary')
  header.writeUInt32LE(texts.length, 4)
  const body = Buffer.alloc(4 + 84 + 65 + 4 + 4 + 1)
  let offset = 0
  const integer = (value: number) => {
    body.writeUInt32LE(value, offset)
    offset += 4
  }
  const number = (value: number) => {
    body.writeDoubleLE(value, offset)
    offset += 8
  }
  integer(1)
  for (const index of [0, 1, 1, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff]) {
    integer(index)
  }
  for (const value of [1, 1.5, 0.25, 0, 4, 0.5]) {
    number(value)
  }
  integer(1)
  for (const index of [2, 3, 0xffffffff, 0xffffffff]) {
    integer(index)
  }
  for (const value of [1, 1.5, 0.25, 0, 4, 0.5]) {
    number(value)
  }
  offset += 1
  integer(0)
  integer(0)
  body[offset] = 10
  return Buffer.concat([header, texts, body])
}

it('rejects every truncated output plus invalid references, counts, numbers and final markers', () => {
  const bytes = output()
  const rows = 8 + bytes.readUInt32LE(4)
  expect(decodeRustClaudeRollups(bytes).sessions[0].locationBreakdown[0].projectLabel).toBe('项目')
  for (let size = 0; size < bytes.length; size++) {
    expect(() => decodeRustClaudeRollups(bytes.subarray(0, size))).toThrow()
  }
  const mutations: ((bytes: Buffer) => void)[] = [
    (bytes) => bytes.writeUInt32LE(0xffffffff, rows),
    (bytes) => bytes.writeUInt32LE(99, rows + 4),
    (bytes) => bytes.writeUInt32LE(0xffffffff, rows + 4),
    (bytes) => bytes.writeDoubleLE(2 ** 53, rows + 36),
    (bytes) => bytes.writeDoubleLE(Number.NaN, rows + 44),
    (bytes) => {
      bytes[bytes.length - 10] = 2
    },
    (bytes) => {
      bytes[bytes.length - 1] = 0
    }
  ]
  for (const mutate of mutations) {
    const invalid = Buffer.from(bytes)
    mutate(invalid)
    expect(() => decodeRustClaudeRollups(invalid)).toThrow()
  }
  expect(() => decodeRustClaudeRollups(Buffer.concat([bytes, Buffer.from([10])]))).toThrow()
})

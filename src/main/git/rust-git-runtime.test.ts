import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { StatusPorcelainParser } from '../../shared/git/status/git-status-porcelain-parser'
import { parseWorktreeList } from '../../shared/git/worktrees/git-worktree-porcelain-parser'
import {
  disposeRustGitRuntime,
  parsePorcelainV1ViaRust,
  parsePorcelainV2ViaRust,
  parseWorktreeListViaRust,
  waitForIndexLockReleaseViaRust
} from './rust-git-runtime'
import {
  canProveUnchangedByStamp,
  DIFF_STAMP_RACY_WRITE_MARGIN_MS,
  isDiffStampClockSkewed,
  readWorktreeDiffStamp
} from './source-control/input-stamps/worktree-diff-stamp'
import { readStatusPorcelain } from './source-control/status/status-porcelain-stream'
import { readWorktreeList } from './worktrees/catalog/worktree-list-reader'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Tavro Test',
      GIT_AUTHOR_EMAIL: 'test@tavro.local',
      GIT_COMMITTER_NAME: 'Tavro Test',
      GIT_COMMITTER_EMAIL: 'test@tavro.local'
    }
  })
}

afterEach(() => {
  disposeRustGitRuntime()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('rust-git-runtime real-binary E2E and parity', () => {
  it('matches TS StatusPorcelainParser on branch headers, renames, C-quoted UTF-8, and untracked expansion', async () => {
    const sample = [
      '# branch.oid 1234567890abcdef',
      '# branch.head main',
      '# branch.upstream origin/main',
      '# branch.ab +3 -2',
      '2 R. N... 100644 100644 100644 aaaa bbbb R100 new.ts\told.ts',
      '1 .M N... 100644 100644 100644 aaaa bbbb "dir/\\344\\270\\255\\346\\226\\207.txt"',
      'u UU N... 100644 100644 100644 100644 aa bb cc conflict.ts',
      '? a/',
      '! ignored.log',
      ''
    ].join('\n')

    const tsParser = new StatusPorcelainParser()
    tsParser.update(sample, 0)
    tsParser.finish()
    tsParser.expandUntrackedDirectories(new Map([['a/', ['a/one.ts', 'a/two.ts']]]), 10)

    const rustResult = await parsePorcelainV2ViaRust(sample, 0, {
      'a/': ['a/one.ts', 'a/two.ts']
    })

    expect(rustResult.needsRescan).toBe(false)
    expect(rustResult.parsed.branch).toEqual(tsParser.branch)
    expect(rustResult.parsed.entries).toEqual(tsParser.entries)
    expect(rustResult.parsed.ignoredPaths).toEqual(tsParser.ignoredPaths)
    expect(rustResult.parsed.unmergedLines).toEqual(tsParser.unmergedLines)
    expect(rustResult.parsed.statusRecords).toEqual(tsParser.statusRecords)
    expect(rustResult.parsed.statusLength).toBe(tsParser.statusLength)
  })

  it('parses porcelain v1 records and worktree list identically to TS reference', async () => {
    const v1 = await parsePorcelainV1ViaRust('R  new.ts\0old.ts\0 M changed.ts\0\0')
    expect(v1).toEqual([
      { xy: 'R ', path: 'new.ts' },
      { xy: ' M', path: 'changed.ts' }
    ])

    const wtSample =
      'worktree /repo/main\0HEAD 1111\0branch refs/heads/main\0\0worktree /repo/wt\0HEAD 2222\0locked reason here\0prunable missing\0\0'
    const tsWt = parseWorktreeList(wtSample, { nulDelimited: true })
    const rustWt = await parseWorktreeListViaRust(wtSample, true)
    expect(rustWt).toEqual(tsWt)
  })

  it('streams status, reads diff stamps with 2s racy-write boundary, waits index.lock, and lists worktrees on a real git repo', async () => {
    const repo = makeTempDir('tavro-git-e2e-')
    const wtDir = path.join(makeTempDir('tavro-git-wt-'), 'linked')

    git(repo, ['init', '-b', 'main'])
    writeFileSync(path.join(repo, 'tracked.txt'), 'v1\n')
    git(repo, ['add', 'tracked.txt'])
    git(repo, ['commit', '-m', 'init'])

    // Modify tracked file and add untracked file
    writeFileSync(path.join(repo, 'tracked.txt'), 'v2\n')
    writeFileSync(path.join(repo, 'untracked.txt'), 'new\n')

    const statusRead = await readStatusPorcelain(repo, {}, 100)
    expect(statusRead.error).toBeUndefined()
    expect(statusRead.parser.branch.branch).toBe('refs/heads/main')
    expect(statusRead.parser.entries.map((e) => `${e.area}:${e.path}`).sort()).toEqual([
      'unstaged:tracked.txt',
      'untracked:untracked.txt'
    ])

    // Linked worktree listing
    git(repo, ['worktree', 'add', '-b', 'feature', wtDir])
    const worktrees = await readWorktreeList(repo)
    expect(worktrees.length).toBe(2)
    expect(worktrees[0].isMainWorktree).toBe(true)
    expect(worktrees[1].path).toBe(wtDir)
    expect(worktrees[1].branch).toBe('refs/heads/feature')

    // Diff stamp & 2s racy-write margin on linked worktree
    const FIXED_NOW_MS = 1_700_000_000_000
    const stampRecent = await readWorktreeDiffStamp(wtDir, 'tracked.txt', true)
    expect(stampRecent).not.toBeNull()
    expect(
      canProveUnchangedByStamp({
        value: 'x',
        newestTimestampMs: FIXED_NOW_MS - 500,
        capturedAtMs: FIXED_NOW_MS
      })
    ).toBe(false)
    expect(
      canProveUnchangedByStamp({
        value: 'x',
        newestTimestampMs: FIXED_NOW_MS - DIFF_STAMP_RACY_WRITE_MARGIN_MS - 10,
        capturedAtMs: FIXED_NOW_MS
      })
    ).toBe(true)
    expect(
      isDiffStampClockSkewed({
        value: 'x',
        newestTimestampMs: FIXED_NOW_MS + 5_000,
        capturedAtMs: FIXED_NOW_MS
      })
    ).toBe(true)

    const oldTime = new Date('2020-01-01T00:00:00.000Z')
    utimesSync(path.join(wtDir, 'tracked.txt'), oldTime, oldTime)
    const stampBefore = await readWorktreeDiffStamp(wtDir, 'tracked.txt', true)
    writeFileSync(path.join(wtDir, 'tracked.txt'), 'v2-in-wt\n')
    const stampAfter = await readWorktreeDiffStamp(wtDir, 'tracked.txt', true)
    expect(stampAfter?.value).not.toBe(stampBefore?.value)

    // Index lock wait & release
    const lockFile = path.join(repo, '.git', 'index.lock')
    writeFileSync(lockFile, '')
    setTimeout(() => {
      try {
        unlinkSync(lockFile)
      } catch {
        /* ignore */
      }
    }, 80)
    const lockResult = await waitForIndexLockReleaseViaRust(repo, {
      pollMs: 20,
      maxWaitMs: 500
    })
    expect(lockResult.released).toBe(true)
    expect(lockResult.timedOut).toBe(false)
  })
})

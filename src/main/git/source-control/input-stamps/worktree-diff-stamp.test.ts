import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { disposeRustGitRuntime } from '../../rust-git-runtime'
import { readHostFilesStamp } from './worktree-diff-stamp'

const tempDirs: string[] = []

afterEach(() => {
  disposeRustGitRuntime()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

it('invalidates a file stamp after a same-size rewrite with a preserved mtime', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tavro-diff-stamp-'))
  tempDirs.push(dir)
  const filePath = path.join(dir, 'sample.txt')

  writeFileSync(filePath, 'hello')
  const fixedTime = new Date(1_700_000_000_000)
  utimesSync(filePath, fixedTime, fixedTime)
  const before = await readHostFilesStamp([filePath])

  // Rewrite with identical byte length and restore mtime; ctime still advances on POSIX.
  writeFileSync(filePath, 'world')
  utimesSync(filePath, fixedTime, fixedTime)
  const after = await readHostFilesStamp([filePath])

  expect(before).not.toBeNull()
  expect(after).not.toBeNull()
  expect(after?.value).not.toBe(before?.value)
  expect(after?.newestTimestampMs).toBeGreaterThanOrEqual(before?.newestTimestampMs ?? 0)
})

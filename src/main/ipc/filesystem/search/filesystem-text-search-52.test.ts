import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as rgSpawn from '../../../ripgrep/bundled-ripgrep-spawn'
import { runRustWorkspaceTextSearch } from '../../../ripgrep/rust-workspace-text-search'

const createdDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  createdDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('5.2 full-text content search (Rust workspace-search-text)', () => {
  it('matches ripgrep JSON results, clamps long lines, and reports invalid regex diagnostics', async () => {
    const root = await makeTempDir('tavro-ws-text-')
    await mkdir(join(root, 'src'), { recursive: true })
    const longLine = `${'x'.repeat(280)}TARGET_TOKEN${'y'.repeat(280)}`
    await writeFile(join(root, 'src/a.ts'), `const first = "TARGET_TOKEN"\n${longLine}\n`, 'utf8')
    await writeFile(join(root, 'src/b.ts'), 'const other = "TARGET_TOKEN"\n', 'utf8')

    let spawnedCalled = false
    let releasedCalled = false
    const result = await runRustWorkspaceTextSearch({
      hostManaged: true,
      options: {
        rootPath: root,
        query: 'TARGET_TOKEN',
        caseSensitive: true,
        wholeWord: false,
        useRegex: false,
        maxResults: 2
      },
      rootPath: root,
      resultRootPath: root,
      onSpawn: () => {
        spawnedCalled = true
        return () => {
          releasedCalled = true
        }
      }
    })
    expect(spawnedCalled).toBe(true)
    expect(releasedCalled).toBe(true)
    expect(result.totalMatches).toBe(2)
    expect(result.truncated).toBe(true)
    const allMatches = result.files.flatMap((f) => f.matches)
    expect(allMatches.length).toBe(2)

    // Full search without truncation verifies long-line clamping
    const full = await runRustWorkspaceTextSearch({
      hostManaged: true,
      options: {
        rootPath: root,
        query: 'TARGET_TOKEN',
        caseSensitive: true,
        wholeWord: false,
        useRegex: false,
        maxResults: 20
      },
      rootPath: root,
      resultRootPath: root,
      onSpawn: () => () => undefined
    })
    expect(full.totalMatches).toBe(3)
    expect(full.truncated).toBe(false)
    const clamped = full.files.flatMap((f) => f.matches).find((m) => m.displayColumn !== undefined)
    expect(clamped).toBeDefined()
    expect(clamped?.column).toBe(281)
    expect(clamped?.matchLength).toBe(12)
    expect(clamped?.lineContent.startsWith('…')).toBe(true)
    expect(clamped?.lineContent.endsWith('…')).toBe(true)

    // Invalid regex triggers diagnostic error
    await expect(
      runRustWorkspaceTextSearch({
        hostManaged: true,
        options: {
          rootPath: root,
          query: '[unclosed',
          caseSensitive: false,
          wholeWord: false,
          useRegex: true
        },
        rootPath: root,
        resultRootPath: root,
        onSpawn: () => () => undefined
      })
    ).rejects.toThrow(/Search failed \(2\)/)
  })

  // Desktop launches rg through the host; the direct CLI checks cwd before spawning its own rg.
  it.each([true, false])('classifies missing cwd (hostManaged: %s)', async (hostManaged) => {
    const root = await makeTempDir('tavro-ws-text-cwd-')
    const missing = join(root, 'does-not-exist')
    const launch = vi.spyOn(rgSpawn, 'spawnResolvedRipgrep')
    try {
      await expect(
        runRustWorkspaceTextSearch({
          hostManaged,
          options: { rootPath: missing, query: 'TARGET_TOKEN' },
          rootPath: missing,
          resultRootPath: missing,
          onSpawn: () => () => undefined
        })
      ).rejects.toThrow(/not reachable/i)
      expect(launch).toHaveBeenCalledTimes(hostManaged ? 1 : 0)
      if (hostManaged) {
        expect(launch.mock.calls[0][2].cwd).toBe(missing)
      }
    } finally {
      launch.mockRestore()
    }
  })
})

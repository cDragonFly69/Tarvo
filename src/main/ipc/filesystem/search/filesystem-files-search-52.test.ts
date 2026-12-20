import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnProcess } from '@tavro/process-host'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileInventoryCapacityError } from '../../../../shared/file-listing/file-inventory-budget'
import { isFileListingCancellation } from '../../../../shared/file-listing/file-listing-cancellation'
import { MarkdownDocumentListingCapacityError } from '../../../../shared/file-listing/markdown-document-listing-limits'
import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import * as ripgrepPath from '../../../ripgrep/bundled-ripgrep-path'
import { runBundledRipgrepTextSearch } from '../../../ripgrep/bundled-ripgrep-text-search'
import { runRustWorkspaceTextSearch } from '../../../ripgrep/rust-workspace-text-search'
import { PATH_ACCESS_DENIED_MESSAGE } from '../access/filesystem-auth'
import { listQuickOpenFiles } from './filesystem-list-files'
import { listMarkdownDocuments } from './markdown-documents'
import { runRustWorkspaceListFiles } from './rust-workspace-list-files'
import { runRustWorkspaceMarkdownListing } from './rust-workspace-markdown-listing'

const createdDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  createdDirs.push(dir)
  return dir
}

function createAllowedStore(allowedRoot: string): RuntimeStore {
  const store = {
    getSettings: () => ({ workspaceDir: allowedRoot }),
    getRepos: () => [{ id: 'repo-1', path: allowedRoot }],
    getWorktrees: () => [],
    getFolderWorkspaces: () => [{ id: 'folder-1', folderPath: allowedRoot }],
    getRuntimeEnvironments: () => [],
    getProjects: () => []
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub implements only the RuntimeStore readers called by resolveAuthorizedPath and getLocalGitOptionsForRegisteredWorktree.
  return store as unknown as RuntimeStore
}

async function runSubcommandStdin(
  subcommand: string,
  request: Record<string, unknown>,
  rawBytes: Buffer
): Promise<unknown> {
  const child = spawnProcess({
    program: resolveRustRuntimePath(),
    args: [subcommand],
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const stdoutChunks: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))
  const closePromise = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => resolve(code))
  })
  child.stdin.write(`${JSON.stringify(request)}\n`)
  child.stdin.write(rawBytes)
  child.stdin.end()
  const exitCode = await closePromise
  expect(exitCode).toBe(0)
  return JSON.parse(Buffer.concat(stdoutChunks).toString('utf8'))
}

afterEach(async () => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('5.2 bounded file listing (Rust workspace-list-files)', () => {
  it('preserves two-phase primary-before-ignored priority, serialized byte budget, and nameFilterTokens', async () => {
    const root = await makeTempDir('tavro-ws-list-')
    await mkdir(join(root, 'src'), { recursive: true })
    await mkdir(join(root, 'dist'), { recursive: true })
    await mkdir(join(root, 'node_modules/pkg'), { recursive: true })
    await mkdir(join(root, '.git'), { recursive: true })

    await writeFile(join(root, '.gitignore'), 'dist/\n')
    await writeFile(join(root, 'src/alpha.ts'), 'export const a = 1\n')
    await writeFile(join(root, 'src/beta.ts'), 'export const b = 2\n')
    await writeFile(join(root, 'dist/ignored-1.js'), 'console.log(1)\n')
    await writeFile(join(root, 'dist/ignored-2.js'), 'console.log(2)\n')
    await writeFile(join(root, 'node_modules/pkg/index.js'), 'module.exports = {}\n')

    const store = createAllowedStore(root)

    // Bounded maxResults gives primary (non-ignored) files first claim before ignored files
    const bounded = await listQuickOpenFiles(root, store, undefined, undefined, 3)
    expect(bounded.length).toBe(3)
    expect(bounded).toContain('src/alpha.ts')
    expect(bounded).toContain('src/beta.ts')
    expect(bounded.some((p) => p.includes('node_modules'))).toBe(false)

    // Serialized byte budget strictly caps JSON array size
    const byteCapped = await listQuickOpenFiles(root, store, undefined, undefined, undefined, 32)
    expect(Buffer.byteLength(JSON.stringify(byteCapped), 'utf8')).toBeLessThanOrEqual(32)
    expect(byteCapped.length).toBeGreaterThan(0)

    // nameFilterTokens runs in Rust and matches across primary + ignored passes
    const filtered = await listQuickOpenFiles(
      root,
      store,
      undefined,
      undefined,
      10,
      undefined,
      undefined,
      {
        nameFilterTokens: ['ignored', '2']
      }
    )
    expect(filtered).toEqual(['dist/ignored-2.js'])

    // includeIgnored: false omits gitignored dist/
    const primaryOnly = await listQuickOpenFiles(
      root,
      store,
      undefined,
      undefined,
      10,
      undefined,
      undefined,
      { includeIgnored: false }
    )
    expect(primaryOnly.some((p) => p.startsWith('dist/'))).toBe(false)
  })

  it.skipIf(process.platform === 'win32')(
    'keeps primary priority and exact UTF-8 bytes across piped WSL passes',
    async () => {
      const root = await makeTempDir('tavro-ws-pipe-')
      await writeFile(join(root, '一.ts'), '')
      await writeFile(join(root, '二.ts'), '')
      const program = await ripgrepPath.bundledRipgrepCommandAsync(false)
      // Only substitute the guest executable. Both rg and Rust run against the real pipe.
      const resolver = vi
        .spyOn(ripgrepPath, 'bundledRipgrepCommandAsync')
        .mockResolvedValue(program)
      try {
        const files = ['一.ts', '二.ts']
        const budget = Buffer.byteLength(JSON.stringify(files))
        const run = (maxSerializedBytes: number) =>
          runRustWorkspaceListFiles({
            authorizedRootPath: root,
            wslDistroForOutput: 'Ubuntu',
            primaryArgs: ['--files', '--null', '--glob', '一.ts', '.'],
            ignoredPassArgs: ['--files', '--null', '--no-ignore', '.'],
            excludePathPrefixes: [],
            includeIgnored: true,
            maxSerializedBytes
          })
        expect(await run(budget)).toMatchObject({ files, serializedBytes: budget })
        expect((await run(budget - 1)).files).toEqual(['一.ts'])
      } finally {
        resolver.mockRestore()
      }
    }
  )

  it('enforces FileInventoryBudget, allowlist root authorization, symlink escape, invalid UTF-8, and WSL backslash rejection', async () => {
    const allowed = await makeTempDir('tavro-ws-list-allowed-')
    const outside = await makeTempDir('tavro-ws-list-outside-')
    await writeFile(join(allowed, 'a.ts'), 'export {}\n')
    await writeFile(join(allowed, 'b.ts'), 'export {}\n')
    await writeFile(join(outside, 'secret.ts'), 'export {}\n')
    await symlink(outside, join(allowed, 'escape-link'))

    const store = createAllowedStore(allowed)
    await expect(listQuickOpenFiles(outside, store)).rejects.toThrow(PATH_ACCESS_DENIED_MESSAGE)
    await expect(listQuickOpenFiles(join(allowed, 'escape-link'), store)).rejects.toThrow(
      PATH_ACCESS_DENIED_MESSAGE
    )

    // FileInventoryCapacityError when inventory budget is exceeded
    await expect(
      runRustWorkspaceListFiles({
        authorizedRootPath: allowed,
        primaryArgs: ['--files', '--null', '.'],
        ignoredPassArgs: ['--files', '--no-ignore', '--null', '.'],
        includeIgnored: true,
        excludePathPrefixes: [],
        maxInventoryBytes: 80
      })
    ).rejects.toBeInstanceOf(FileInventoryCapacityError)

    // Invalid UTF-8 & WSL backslash protocol checks
    const badUtf8 = await runSubcommandStdin(
      'workspace-list-files',
      {
        rootPath: '/repo',
        excludePathPrefixes: [],
        source: { kind: 'stdin' }
      },
      Buffer.from([0x2e, 0x2f, 0xff, 0x00])
    )
    expect(badUtf8).toMatchObject({ status: 'error', kind: 'invalid_utf8' })

    const wslSlash = await runSubcommandStdin(
      'workspace-list-files',
      {
        rootPath: '\\\\wsl.localhost\\Ubuntu\\repo',
        excludePathPrefixes: [],
        wslDistroForOutput: 'Ubuntu',
        source: { kind: 'stdin' }
      },
      Buffer.from('./bad\\file.ts\0', 'utf8')
    )
    expect(wslSlash).toMatchObject({ status: 'error', kind: 'wsl_backslash' })

    // Explicit error when Rust binary is missing (no silent fallback)
    await expect(
      runRustWorkspaceListFiles({
        authorizedRootPath: allowed,
        primaryArgs: ['--files', '--null', '.'],
        ignoredPassArgs: ['--files', '--no-ignore', '--null', '.'],
        includeIgnored: true,
        excludePathPrefixes: [],
        executable: join(allowed, 'missing-tavro-rust')
      })
    ).rejects.toThrow(/failed to start/i)
  })

  it.skipIf(process.platform === 'win32')(
    'cancels promptly via AbortSignal and kills spawned child process',
    async () => {
      const root = await makeTempDir('tavro-ws-list-cancel-')
      const marker = join(root, 'rg.pid')
      const fakeRg = join(root, 'fake-rg.sh')
      await writeFile(fakeRg, `#!/bin/sh\necho $$ > "${marker}"\nexec sleep 30\n`, 'utf8')
      await chmod(fakeRg, 0o755)

      const controller = new AbortController()
      const promise = runRustWorkspaceListFiles({
        authorizedRootPath: root,
        primaryArgs: [],
        ignoredPassArgs: [],
        includeIgnored: false,
        excludePathPrefixes: [],
        rgProgram: fakeRg,
        signal: controller.signal
      })
      const cancelled = expect(promise).rejects.toSatisfy(isFileListingCancellation)
      try {
        // A new executable can take several seconds to clear macOS launch checks.
        await vi.waitFor(
          async () => {
            expect(Number(await readFile(marker, 'utf8'))).toBeGreaterThan(0)
          },
          { timeout: 5000 }
        )
      } finally {
        controller.abort()
        await cancelled
      }
      const pid = Number(await readFile(marker, 'utf8'))
      expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }))
    }
  )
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
    const result = await runBundledRipgrepTextSearch({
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
    const full = await runBundledRipgrepTextSearch({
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
      runBundledRipgrepTextSearch({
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

    // Missing cwd error classification
    await expect(
      runRustWorkspaceTextSearch({
        options: {
          rootPath: join(root, 'does-not-exist'),
          query: 'TARGET_TOKEN'
        },
        rootPath: join(root, 'does-not-exist'),
        resultRootPath: join(root, 'does-not-exist'),
        onSpawn: () => () => undefined
      })
    ).rejects.toThrow(/not reachable/i)
  })
})

describe('5.2 markdown document listing (Rust workspace-list-markdown)', () => {
  it('lists and sorts markdown documents, excludes hidden/node_modules except .github, and enforces capacity limits', async () => {
    const root = await makeTempDir('tavro-ws-md-')
    await mkdir(join(root, 'docs'), { recursive: true })
    await mkdir(join(root, '.github'), { recursive: true })
    await mkdir(join(root, '.hidden'), { recursive: true })
    await mkdir(join(root, 'node_modules/pkg'), { recursive: true })

    await writeFile(join(root, 'README.md'), '# root\n')
    await writeFile(join(root, 'docs/guide.mdx'), '# guide\n')
    await writeFile(join(root, 'docs/NOTES.MARKDOWN'), '# notes\n')
    await writeFile(join(root, '.github/CONTRIBUTING.md'), '# contrib\n')
    await writeFile(join(root, '.hidden/secret.md'), '# secret\n')
    await writeFile(join(root, 'node_modules/pkg/README.md'), '# pkg\n')
    await writeFile(join(root, 'docs/code.ts'), 'export {}\n')

    const docs = await listMarkdownDocuments(root)
    expect(docs.map((d) => d.relativePath)).toEqual([
      '.github/CONTRIBUTING.md',
      'docs/guide.mdx',
      'docs/NOTES.MARKDOWN',
      'README.md'
    ])
    expect(docs[1]).toEqual({
      filePath: join(root, 'docs/guide.mdx'),
      relativePath: 'docs/guide.mdx',
      basename: 'guide.mdx',
      name: 'guide'
    })

    // Capacity limit triggers MarkdownDocumentListingCapacityError
    await expect(
      runRustWorkspaceMarkdownListing({
        rootPath: root,
        maxDocuments: 2
      })
    ).rejects.toBeInstanceOf(MarkdownDocumentListingCapacityError)
  })
})

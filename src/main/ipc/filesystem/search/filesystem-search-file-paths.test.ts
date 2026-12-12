import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnProcess } from '@tavro/process-host'
import { afterEach, describe, expect, it } from 'vitest'
import {
  QuickOpenPathRanker,
  QUICK_OPEN_QUERY_MAX_BYTES
} from '../../../../shared/quick-open/quick-open-path-search'
import {
  RipgrepFilenameEncodingError,
  RipgrepFilenameError
} from '../../../../shared/ripgrep/ripgrep-filename-decoder'
import { isFileListingCancellation } from '../../../../shared/file-listing/file-listing-cancellation'
import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import { PATH_ACCESS_DENIED_MESSAGE } from '../access/filesystem-auth'
import { searchQuickOpenFilePaths } from './filesystem-search-file-paths'
import { runRustWorkspacePathSearch } from './rust-workspace-path-search'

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

async function runStdinProtocol(
  request: Record<string, unknown>,
  rawBytes: Buffer
): Promise<unknown> {
  const child = spawnProcess({
    program: resolveRustRuntimePath(),
    args: ['workspace-search-paths'],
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

describe('searchQuickOpenFilePaths (Rust tavro-workspace)', () => {
  it('matches QuickOpenPathRanker parity on real filesystem with exclusions, gitignore, unicode, and numeric sort', async () => {
    const root = await makeTempDir('tavro-ws-search-')
    await mkdir(join(root, 'src'), { recursive: true })
    await mkdir(join(root, 'packages/app'), { recursive: true })
    await mkdir(join(root, 'packages/app2'), { recursive: true })
    await mkdir(join(root, 'node_modules/pkg'), { recursive: true })
    await mkdir(join(root, '.git'), { recursive: true })
    await mkdir(join(root, '.github/workflows'), { recursive: true })
    await mkdir(join(root, 'docs'), { recursive: true })

    await writeFile(join(root, '.gitignore'), 'ignored-app.ts\n')
    await writeFile(join(root, 'ignored-app.ts'), 'export {}\n')
    await writeFile(join(root, 'src/UserProfileCard.ts'), 'export {}\n')
    await writeFile(join(root, 'src/item10.ts'), 'export {}\n')
    await writeFile(join(root, 'src/item2.ts'), 'export {}\n')
    await writeFile(join(root, 'src/item02.ts'), 'export {}\n')
    await writeFile(join(root, 'packages/app/app-entry.ts'), 'export {}\n')
    await writeFile(join(root, 'packages/app2/app-entry.ts'), 'export {}\n')
    await writeFile(join(root, 'node_modules/pkg/app-entry.ts'), 'export {}\n')
    await writeFile(join(root, '.git/HEAD'), 'ref: refs/heads/main\n')
    await writeFile(join(root, '.github/workflows/app-ci.yml'), 'name: ci\n')
    await writeFile(join(root, 'docs/cafe\u0301-guide.md'), '# cafe\n')

    const store = createAllowedStore(root)

    // Exclude packages/app without hiding packages/app2; exclude gitignored when includeIgnored=false.
    const primary = await searchQuickOpenFilePaths(root, store, {
      query: 'app',
      limit: 50,
      includeIgnored: false,
      excludePaths: [join(root, 'packages/app')]
    })
    expect(primary.truncated).toBe(false)
    expect(primary.paths).toEqual(['.github/workflows/app-ci.yml', 'packages/app2/app-entry.ts'])
    expect(primary.totalCount).toBe(2)

    // Include gitignored when includeIgnored is true (default).
    const withIgnored = await searchQuickOpenFilePaths(root, store, {
      query: 'ignored-app',
      limit: 10,
      includeIgnored: true
    })
    expect(withIgnored.paths).toEqual(['ignored-app.ts'])

    // Numeric collation + tie-break parity with JS QuickOpenPathRanker.
    const items = await searchQuickOpenFilePaths(root, store, {
      query: 'item',
      limit: 2,
      includeIgnored: false
    })
    const jsRanker = new QuickOpenPathRanker('item', 2)
    for (const candidate of ['src/item10.ts', 'src/item2.ts', 'src/item02.ts']) {
      jsRanker.consider(candidate)
    }
    expect(items).toEqual({
      ...jsRanker.result(),
      truncated: true
    })

    // CamelCase separator variant + Unicode NFC/NFD parity.
    const camel = await searchQuickOpenFilePaths(root, store, {
      query: 'user-profile',
      limit: 10
    })
    expect(camel.paths).toEqual(['src/UserProfileCard.ts'])

    const unicode = await searchQuickOpenFilePaths(root, store, {
      query: 'café',
      limit: 10
    })
    expect(unicode.paths).toHaveLength(1)
    expect(unicode.paths[0].normalize('NFC')).toBe('docs/café-guide.md')
  })

  it('enforces allowed-root authorization, symlink escape rejection, and oversized query guard', async () => {
    const allowedRoot = await makeTempDir('tavro-ws-allowed-')
    const outsideRoot = await makeTempDir('tavro-ws-outside-')
    await writeFile(join(outsideRoot, 'secret.ts'), 'secret\n')
    await symlink(outsideRoot, join(allowedRoot, 'escape-link'))

    const store = createAllowedStore(allowedRoot)

    await expect(
      searchQuickOpenFilePaths(outsideRoot, store, { query: 'secret', limit: 10 })
    ).rejects.toThrow(PATH_ACCESS_DENIED_MESSAGE)

    await expect(
      searchQuickOpenFilePaths(join(allowedRoot, 'escape-link'), store, {
        query: 'secret',
        limit: 10
      })
    ).rejects.toThrow(PATH_ACCESS_DENIED_MESSAGE)

    const oversized = await searchQuickOpenFilePaths(allowedRoot, store, {
      query: 'a'.repeat(QUICK_OPEN_QUERY_MAX_BYTES + 1),
      limit: 10
    })
    expect(oversized).toEqual({ paths: [], totalCount: 0, truncated: false })
  })

  it('rejects path traversal, invalid UTF-8, WSL backslash, and over-limit path bytes without fallback', async () => {
    const traversal = await runStdinProtocol(
      {
        rootPath: '/repo',
        query: 'secret',
        limit: 10,
        excludePathPrefixes: [],
        source: { kind: 'stdin' }
      },
      Buffer.from('../secret.ts\0src/../secret.ts\0/etc/secret.ts\0./ok/secret.ts\0')
    )
    expect(traversal).toEqual({
      status: 'ok',
      paths: ['ok/secret.ts'],
      totalCount: 1,
      truncated: false
    })

    const badUtf8 = await runStdinProtocol(
      {
        rootPath: '/repo',
        query: 'ok',
        limit: 10,
        excludePathPrefixes: [],
        source: { kind: 'stdin' }
      },
      Buffer.concat([Buffer.from('src/ok.ts\0bad'), Buffer.from([0xff]), Buffer.from('.ts\0')])
    )
    expect(badUtf8).toMatchObject({ status: 'error', kind: 'invalid_utf8' })

    const wslBackslash = await runStdinProtocol(
      {
        rootPath: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo',
        query: 'bad',
        limit: 10,
        excludePathPrefixes: [],
        wslDistroForOutput: 'Ubuntu',
        source: { kind: 'stdin' }
      },
      Buffer.from('/home/dev/repo/bad\\file.ts\0')
    )
    expect(wslBackslash).toMatchObject({ status: 'error', kind: 'wsl_backslash' })

    const tooLong = await runStdinProtocol(
      {
        rootPath: '/repo',
        query: 'a',
        limit: 10,
        excludePathPrefixes: [],
        maxPathBytes: 64,
        source: { kind: 'stdin' }
      },
      Buffer.from(`src/${'a'.repeat(128)}.ts\0`)
    )
    expect(tooLong).toMatchObject({ status: 'error', kind: 'path_too_large' })

    // Missing Rust binary must fail explicitly (no silent TS fallback).
    await expect(
      runRustWorkspacePathSearch({
        rgArgs: ['--files', '.'],
        authorizedRootPath: tmpdir(),
        query: 'a',
        limit: 10,
        excludePathPrefixes: [],
        executable: join(tmpdir(), 'missing-tavro-rust-binary-99999')
      })
    ).rejects.toThrow(/failed to start|ENOENT/i)
  })

  it('cancels in-flight search via AbortSignal and terminates the inner child process cleanly', async () => {
    const root = await makeTempDir('tavro-ws-abort-')
    const pidFile = join(root, 'slow-rg.pid')
    const fakeRg = join(root, 'fake-rg.sh')
    await writeFile(fakeRg, `#!/bin/sh\necho $$ > "${pidFile}"\nexec sleep 30\n`)
    await chmod(fakeRg, 0o755)

    // Pre-aborted signal rejects immediately.
    const preAborted = new AbortController()
    preAborted.abort()
    await expect(
      runRustWorkspacePathSearch({
        rgArgs: [],
        authorizedRootPath: root,
        query: 'a',
        limit: 10,
        excludePathPrefixes: [],
        rgProgram: fakeRg,
        signal: preAborted.signal
      })
    ).rejects.toSatisfy((error: unknown) => isFileListingCancellation(error))

    // In-flight abort cancels and kills the inner fake-rg process.
    const controller = new AbortController()
    const promise = runRustWorkspacePathSearch({
      rgArgs: [],
      authorizedRootPath: root,
      query: 'a',
      limit: 10,
      excludePathPrefixes: [],
      rgProgram: fakeRg,
      signal: controller.signal
    })
    const cancelled = expect(promise).rejects.toSatisfy((error: unknown) =>
      isFileListingCancellation(error)
    )
    try {
      await expect.poll(async () => Number(await readFile(pidFile, 'utf8'))).toBeGreaterThan(0)
    } finally {
      controller.abort()
      await cancelled
    }
    const pid = Number(await readFile(pidFile, 'utf8'))
    expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }))

    // Verify the error-class mapping helper is wired (types and classes stay aligned).
    expect(new RipgrepFilenameEncodingError()).toBeInstanceOf(RipgrepFilenameError)
  })
})

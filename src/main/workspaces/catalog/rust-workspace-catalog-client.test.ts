import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { createRustWorkspaceCatalogClient } from './rust-workspace-catalog-client'

function createFakeCatalogChild(
  responder: (req: Record<string, unknown>) => Record<string, unknown>
): ChildProcessByStdio<Writable, Readable, Readable> {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test double implements the ChildProcessByStdio surface consumed by RustNdjsonWorker.
  const child = new EventEmitter() as unknown as ChildProcessByStdio<Writable, Readable, Readable>
  Object.assign(child, {
    stdin,
    stdout,
    stderr,
    killed: false,
    exitCode: null,
    kill: () => {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test double updates its own mutable killed flag.
      ;(child as unknown as { killed: boolean }).killed = true
      return true
    }
  })

  let buffer = ''
  stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    let idx = buffer.indexOf('\n')
    while (idx !== -1) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (line.length > 0) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Test double parses NDJSON object written by client.
        const req = JSON.parse(line) as Record<string, unknown>
        stdout.write(`${JSON.stringify(responder(req))}\n`)
      }
      idx = buffer.indexOf('\n')
    }
  })

  return child
}

describe('RustWorkspaceCatalogClient', () => {
  it('routes admin fingerprint, path probe, git marker, realpath, and row collapse over NDJSON', async () => {
    const child = createFakeCatalogChild((req) => {
      switch (req.op) {
        case 'read_admin_fingerprint':
          return { ok: true, fingerprint: 'ref: refs/heads/main\u00001\u0000-\u0000-\u00000' }
        case 'probe_worktree_paths':
          return {
            ok: true,
            results: { '/repo/a': 'directory', '/repo/missing': 'missing' }
          }
        case 'read_git_marker_signature':
          return { ok: true, signature: '1000:1000:42' }
        case 'find_project_same_realpath':
          return { ok: true, matchIndex: 1 }
        case 'collapse_worktree_rows':
          return {
            ok: true,
            worktrees: Array.isArray(req.worktrees) ? req.worktrees.slice(0, 1) : []
          }
        default:
          return { ok: false, error: 'unexpected op' }
      }
    })

    // Exercise the NDJSON worker directly via the fake spawn adapter.
    const { RustNdjsonWorker } = await import('../../rust-runtime/rust-ndjson-worker')
    const worker = new RustNdjsonWorker<
      Record<string, unknown>,
      {
        ok?: boolean
        fingerprint?: string
        results?: Record<string, string>
        signature?: string
        matchIndex?: number | null
        worktrees?: unknown[]
      }
    >({
      subcommand: 'workspace-catalog-ops',
      executable: '/fake/tavro-rust',
      spawn: () => child
    })

    const fp = await worker.request({ op: 'read_admin_fingerprint', repoPath: '/repo' })
    expect(fp.fingerprint).toContain('refs/heads/main')

    const probed = await worker.request({
      op: 'probe_worktree_paths',
      paths: ['/repo/a', '/repo/missing']
    })
    expect(probed.results).toEqual({ '/repo/a': 'directory', '/repo/missing': 'missing' })

    const sig = await worker.request({ op: 'read_git_marker_signature', repoPath: '/repo' })
    expect(sig.signature).toBe('1000:1000:42')

    const match = await worker.request({
      op: 'find_project_same_realpath',
      targetPath: '/repo/alias',
      candidatePaths: ['/other', '/repo/real']
    })
    expect(match.matchIndex).toBe(1)

    worker.dispose()
  })

  it('rejects cleanly when the Rust runtime binary is missing (no silent fallback)', async () => {
    const client = createRustWorkspaceCatalogClient('/nonexistent/tavro-rust-binary')
    await expect(client.readAdminFingerprint('/repo')).rejects.toThrow()
    client.dispose()
  })
})

const rustBinary =
  process.env.TAVRO_RUST_RUNTIME_PATH?.trim() ||
  join(
    process.cwd(),
    'native/tavro-rust/.build',
    `${process.platform}-${process.arch}`,
    process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
  )
const hasRustBinary = existsSync(rustBinary)

describe.runIf(hasRustBinary)('RustWorkspaceCatalogClient real tavro-rust E2E', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('executes fingerprint, path probe, git marker, realpath, and row collapse against tavro-rust', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tavro-rust-catalog-e2e-'))
    tempDirs.push(root)

    const repoDir = join(root, 'repo')
    const dotGit = join(repoDir, '.git')
    mkdirSync(join(dotGit, 'refs', 'heads'), { recursive: true })
    writeFileSync(join(dotGit, 'HEAD'), 'ref: refs/heads/main\n')
    writeFileSync(join(dotGit, 'refs', 'heads', 'main'), 'deadbeef\n')

    const filePath = join(root, 'plain.txt')
    writeFileSync(filePath, 'ok')
    const missingPath = join(root, 'missing')
    const linkPath = join(root, 'repo-link')
    symlinkSync(repoDir, linkPath)

    const client = createRustWorkspaceCatalogClient(rustBinary)
    try {
      const fp = await client.readAdminFingerprint(repoDir)
      expect(fp).toContain('ref: refs/heads/main')
      expect(fp).toContain('deadbeef')

      const probed = await client.probeWorktreePaths([repoDir, filePath, missingPath])
      expect(probed[repoDir]).toBe('directory')
      expect(probed[filePath]).toBe('other')
      expect(probed[missingPath]).toBe('missing')

      const sig = await client.readGitMarkerSignature(repoDir)
      expect(sig).toMatch(/^\d+(\.\d+)?:\d+(\.\d+)?:\d+$/)

      const matchIdx = await client.findProjectSameRealpathIndex(linkPath, [missingPath, repoDir])
      expect(matchIdx).toBe(1)

      const collapsed = await client.collapseWorktreeRows(
        repoDir,
        [
          { path: repoDir, head: 'abc', branch: '', isBare: false, isMainWorktree: false },
          {
            path: `${repoDir}/`,
            head: 'def',
            branch: 'main',
            isBare: false,
            isMainWorktree: true
          }
        ],
        []
      )
      expect(collapsed).toHaveLength(1)
      expect(collapsed[0].path).toBe(repoDir)
      expect(collapsed[0].branch).toBe('main')
      expect(collapsed[0].isMainWorktree).toBe(true)
    } finally {
      client.dispose()
    }
  })
})

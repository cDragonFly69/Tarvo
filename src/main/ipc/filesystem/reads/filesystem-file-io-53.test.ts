import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { getDiskBaselineSignature } from '../../../../shared/file-write/disk-baseline-signature'
import { createRustFileAuthClient } from '../access/rust-file-auth-client'
import { createRustFileIoClient } from './rust-file-io-client'

const rustBinary = join(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)
const authClient = createRustFileAuthClient(rustBinary)
const ioClient = createRustFileIoClient(rustBinary)

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'tavro-53-e2e-')))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

afterAll(() => {
  authClient.dispose()
  ioClient.dispose()
})

describe('5.3 Rust kernel binary availability & explicit failure', () => {
  it('fails explicitly when tavro-rust binary is missing (no silent fallback)', async () => {
    const missingAuth = createRustFileAuthClient('/nonexistent/path/to/tavro-rust')
    const missingIo = createRustFileIoClient('/nonexistent/path/to/tavro-rust')
    try {
      await expect(missingAuth.isDescendantOrEqual('/tmp/a', '/tmp')).rejects.toThrow()
      await expect(missingIo.stat('/tmp')).rejects.toThrow()
    } finally {
      missingAuth.dispose()
      missingIo.dispose()
    }
  })

  it('has built tavro-rust binary available for real-binary E2E tests', () => {
    expect(existsSync(rustBinary)).toBe(true)
  })
})

describe('5.3 Rust workspace-file-auth security kernel', () => {
  it('authorizes inside-root paths and blocks symlink escapes & dangling symlinks', async () => {
    const base = makeTempDir()
    const root = join(base, 'workspace')
    const outside = join(base, 'outside')
    mkdirSync(root)
    mkdirSync(outside)
    writeFileSync(join(root, 'inside.txt'), 'ok')
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    symlinkSync(join(outside, 'secret.txt'), join(root, 'escape-link.txt'))
    symlinkSync(join(outside, 'missing.txt'), join(root, 'dangling-link.txt'))

    const okPath = await authClient.resolveAuthorizedPath({
      targetPath: join(root, 'inside.txt'),
      canonicalizableRoots: [root],
      exactRoots: [],
      registeredWorktreeRoots: []
    })
    expect(okPath).toBe(join(root, 'inside.txt'))

    // Following symlink to outside root must be denied
    await expect(
      authClient.resolveAuthorizedPath({
        targetPath: join(root, 'escape-link.txt'),
        canonicalizableRoots: [root],
        exactRoots: [],
        registeredWorktreeRoots: [],
        preserveSymlink: false
      })
    ).rejects.toThrow('Access denied')

    // Preserving symlink leaf allows acting on the link entry inside root
    const preserved = await authClient.resolveAuthorizedPath({
      targetPath: join(root, 'escape-link.txt'),
      canonicalizableRoots: [root],
      exactRoots: [],
      registeredWorktreeRoots: [],
      preserveSymlink: true
    })
    expect(preserved).toBe(join(root, 'escape-link.txt'))

    // Dangling symlink must be denied
    await expect(
      authClient.resolveAuthorizedPath({
        targetPath: join(root, 'dangling-link.txt'),
        canonicalizableRoots: [root],
        exactRoots: [],
        registeredWorktreeRoots: [],
        preserveSymlink: false
      })
    ).rejects.toThrow('Access denied')
  })

  it('finds first and deepest symlinks strictly below root', async () => {
    const base = makeTempDir()
    const root = join(base, 'root')
    const realSub = join(base, 'real-sub')
    const realLeaf = join(base, 'real-leaf')
    mkdirSync(root)
    mkdirSync(realSub)
    mkdirSync(realLeaf)
    symlinkSync(realSub, join(root, 'link1'))
    symlinkSync(realLeaf, join(realSub, 'link2'))
    writeFileSync(join(realLeaf, 'file.txt'), 'hi')

    const target = join(root, 'link1', 'link2', 'file.txt')
    expect(await authClient.findSymlinkBelowRoot(root, target, 'first')).toBe(join(root, 'link1'))
    expect(await authClient.findSymlinkBelowRoot(root, target, 'deepest')).toBe(
      join(root, 'link1', 'link2')
    )
  })

  it('enforces Windows device-name and network-share gates while exempting WSL UNC', async () => {
    expect(await authClient.checkAutomaticLoadPath('C:\\Users\\me\\NUL.png', true)).toEqual({
      refused: true,
      isNetworkShare: false
    })
    expect(await authClient.checkAutomaticLoadPath('\\\\?\\C:\\repo\\a.png', true)).toEqual({
      refused: true,
      isNetworkShare: false
    })
    expect(await authClient.checkAutomaticLoadPath('\\\\nas\\share\\a.png', true)).toEqual({
      refused: false,
      isNetworkShare: true
    })
    expect(
      await authClient.checkAutomaticLoadPath('\\\\wsl.localhost\\Ubuntu\\home\\a.png', true)
    ).toEqual({
      refused: false,
      isNetworkShare: false
    })
  })
})

describe('5.3 Rust workspace-file-io kernel', () => {
  it('reads text, detects binary NUL bytes, detects extensionless PNGs, and rejects directories/FIFOs', async () => {
    const base = makeTempDir()
    const txt = join(base, 'note.txt')
    const bin = join(base, 'blob.dat')
    const pngNoExt = join(base, 'avatar')
    const fifo = join(base, 'pipe.fifo')

    writeFileSync(txt, 'hello rust 5.3')
    writeFileSync(bin, Buffer.from([0x41, 0x42, 0x00, 0x43]))
    writeFileSync(pngNoExt, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]))

    expect(await ioClient.readFile({ filePath: txt })).toEqual({
      content: 'hello rust 5.3',
      isBinary: false
    })

    const logRes = await ioClient.readFile({ filePath: txt, includeLocalLogMetadata: true })
    expect(logRes.isBinary).toBe(false)
    expect(logRes.fileIdentity).toBeTruthy()

    expect(await ioClient.readFile({ filePath: bin })).toEqual({
      content: '',
      isBinary: true
    })

    const imgRes = await ioClient.readFile({ filePath: pngNoExt, imageBySignature: true })
    expect(imgRes.isBinary).toBe(true)
    expect(imgRes.isImage).toBe(true)
    expect(imgRes.mimeType).toBe('image/png')

    // Reject directory as non-regular file
    await expect(ioClient.readFile({ filePath: base })).rejects.toThrow('Not a regular file')

    // Reject FIFO without hanging (O_NONBLOCK)
    if (process.platform !== 'win32') {
      execFileSync('mkfifo', [fifo])
      await expect(ioClient.readFile({ filePath: fifo })).rejects.toThrow('Not a regular file')
    }
  })

  it('enforces 50 MiB limit and bounded chunk reading', async () => {
    const base = makeTempDir()
    const oversized = join(base, 'huge.txt')
    writeFileSync(oversized, Buffer.alloc(1))
    // Sparse 50 MiB + 1 byte file
    const { truncateSync } = await import('node:fs')
    truncateSync(oversized, 50 * 1024 * 1024 + 1)

    await expect(ioClient.readFile({ filePath: oversized })).rejects.toThrow('File too large')

    const chunked = join(base, 'chunked.txt')
    writeFileSync(chunked, 'abcdefghij')
    const p1 = await ioClient.readFileChunk({ filePath: chunked, offset: 0, length: 4 })
    expect(p1).toEqual({
      contentBase64: Buffer.from('abcd').toString('base64'),
      bytesRead: 4,
      eof: false
    })
    const p2 = await ioClient.readFileChunk({ filePath: chunked, offset: 4, length: 10 })
    expect(p2).toEqual({
      contentBase64: Buffer.from('efghij').toString('base64'),
      bytesRead: 6,
      eof: true
    })
  })

  it('classifies directory entries, sorts naturally, and gates symlinked directory following', async () => {
    const base = makeTempDir()
    const root = join(base, 'root')
    const outside = join(base, 'outside')
    mkdirSync(root)
    mkdirSync(outside)
    mkdirSync(join(root, 'inside-dir'))
    mkdirSync(join(root, 'z_dir'))
    writeFileSync(join(root, 'file100.txt'), '')
    writeFileSync(join(root, 'file99.txt'), '')
    symlinkSync(join(root, 'inside-dir'), join(root, 'link-inside'))
    symlinkSync(outside, join(root, 'link-outside'))

    const noFollow = await ioClient.readDir({
      dirPath: root,
      followSymlinks: false,
      canonicalizableRoots: [root]
    })
    expect(noFollow.map((e) => e.name)).toEqual([
      'inside-dir',
      'z_dir',
      'file99.txt',
      'file100.txt',
      'link-inside',
      'link-outside'
    ])

    const withFollow = await ioClient.readDir({
      dirPath: root,
      followSymlinks: true,
      canonicalizableRoots: [root]
    })
    const linkInside = withFollow.find((e) => e.name === 'link-inside')
    const linkOutside = withFollow.find((e) => e.name === 'link-outside')
    expect(linkInside).toEqual({ name: 'link-inside', isDirectory: true, isSymlink: true })
    expect(linkOutside).toEqual({ name: 'link-outside', isDirectory: false, isSymlink: true })
  })

  it('handles stat, pathExists, write preconditions, atomic bytes replace, create, copy, delete', async () => {
    const base = makeTempDir()
    const filePath = join(base, 'doc.txt')

    await ioClient.createFile(filePath)
    expect(await ioClient.pathExists(filePath)).toBe(true)
    expect(await ioClient.pathExists(join(filePath, 'child'))).toBe(false)

    // Write with disk precondition
    const w1 = await ioClient.writeFile({
      filePath,
      content: 'hello',
      diskPrecondition: { expectedSignature: getDiskBaselineSignature('') }
    })
    expect(w1.ok).toBe(true)

    const wConflict = await ioClient.writeFile({
      filePath,
      content: 'stale',
      diskPrecondition: { expectedSignature: getDiskBaselineSignature('') }
    })
    expect(wConflict).toEqual({ ok: false, diskConflict: 'changed' })

    // Atomic bytes replace with SHA-256 precondition and mode preservation
    const bytesPath = join(base, 'script.sh')
    writeFileSync(bytesPath, 'v1')
    chmodSync(bytesPath, 0o755)
    const sha = createHash('sha256').update('v1').digest('hex')
    const b1 = await ioClient.writeFileBytes({
      filePath: bytesPath,
      bytes: Buffer.from('v2'),
      diskPrecondition: { expectedSha256: sha }
    })
    expect(b1.ok).toBe(true)
    expect(readFileSync(bytesPath, 'utf8')).toBe('v2')

    const bConflict = await ioClient.writeFileBytes({
      filePath: bytesPath,
      bytes: Buffer.from('v3'),
      diskPrecondition: { expectedSha256: sha }
    })
    expect(bConflict).toEqual({ ok: false, diskConflict: 'changed' })

    // Create dir, copy, delete
    const subDir = join(base, 'sub')
    await ioClient.createDir(subDir)
    const copyDest = join(subDir, 'copied.txt')
    await ioClient.copyFile(filePath, copyDest)
    expect(readFileSync(copyDest, 'utf8')).toBe('hello')
    await expect(ioClient.copyFile(filePath, copyDest)).rejects.toThrow()

    await ioClient.deletePath(subDir, true)
    expect(await ioClient.pathExists(subDir)).toBe(false)
  })
})

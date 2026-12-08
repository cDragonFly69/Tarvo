import { createHash } from 'node:crypto'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { openAuthorizedDocPreviewTarget } from '../../shared/document-preview/doc-preview-file-access'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'
import { readNodeFileHandleWithinLimit } from '../../shared/file-content/node-bounded-file-reader'

export const contentSHA256 = (value: string | Uint8Array): string =>
  createHash('sha256').update(value).digest('hex')

export async function privateToolDirectory(path: string): Promise<string> {
  await mkdir(path, { recursive: true, mode: 0o700 })
  const stats = await lstat(path)
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    throw new Error('工具数据目录无效。')
  }
  return realpath(path)
}

export async function assertRegularToolFile(path: string, optional = false): Promise<void> {
  const stats = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (optional && error.code === 'ENOENT') {
      return null
    }
    throw error
  })
  if (stats && (!stats.isFile() || stats.isSymbolicLink())) {
    throw new Error('数据文件必须是普通文件。')
  }
}

export async function readToolFile(
  root: string,
  path: string,
  limit: number,
  since?: number
): Promise<Buffer> {
  if (
    isAbsolute(path) ||
    path
      .split(/[\\/]/)
      .some((part) => !part || part === '.' || part === '..' || part.includes('\0'))
  ) {
    throw new Error('文件路径超出授权目录。')
  }
  const boundary = await realpath(root)
  const target = join(boundary, ...path.split(/[\\/]/))
  const { handle, canonicalTarget, stats } = await openAuthorizedDocPreviewTarget({
    boundaryPath: boundary,
    entryPath: target,
    targetPath: target,
    implicitRootPath: null,
    authorizedRootPaths: []
  })
  try {
    if (
      normalizeRuntimePathForComparison(target) !==
        normalizeRuntimePathForComparison(canonicalTarget) ||
      (since !== undefined && stats.mtimeMs < since)
    ) {
      throw new Error('文件路径或生成时间无法核实。')
    }
    const { buffer } = await readNodeFileHandleWithinLimit(handle, limit)
    const [after, current] = await Promise.all([handle.stat(), lstat(target)])
    if (
      after.mtimeMs !== stats.mtimeMs ||
      after.ctimeMs !== stats.ctimeMs ||
      buffer.length !== stats.size ||
      current.ino !== stats.ino ||
      current.dev !== stats.dev ||
      current.isSymbolicLink()
    ) {
      throw new Error('读取期间文件发生变化。')
    }
    return buffer
  } finally {
    await handle.close()
  }
}

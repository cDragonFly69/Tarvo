import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, lstat, mkdtemp, open, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { assertRegularToolFile, privateToolDirectory } from '../tavro-tool-files'

const execFileAsync = promisify(execFile)
const DOWNLOAD_TIMEOUT_MS = 600_000
const GGUF_MAGIC = Buffer.from('GGUF', 'ascii')

export type DownloadProgress = {
  downloadedBytes: number
  totalBytes: number
  percent: number
  bytesPerSec: number
}

export type ResumableDownloadOptions = {
  urls: readonly string[]
  destination: string
  signal: AbortSignal
  fetcher?: typeof fetch
  minBytes?: number
  expectedSha256?: string
  verifyGgufHeader?: boolean
  onProgress?: (progress: DownloadProgress) => void
}

async function existingSize(path: string): Promise<number> {
  try {
    await assertRegularToolFile(path, true)
    return (await stat(path)).size
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return 0
    }
    throw error
  }
}

export async function verifyGgufFile(path: string, minBytes: number): Promise<boolean> {
  try {
    await assertRegularToolFile(path)
    const info = await stat(path)
    if (info.size < minBytes) {
      return false
    }
    const handle = await open(path, 'r')
    try {
      const header = Buffer.alloc(4)
      const { bytesRead } = await handle.read(header, 0, 4, 0)
      return bytesRead === 4 && header.equals(GGUF_MAGIC)
    } finally {
      await handle.close()
    }
  } catch {
    return false
  }
}

export async function computeFileSha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk)
  }
  return hash.digest('hex')
}

function parseTotalFromContentRange(header: string | null): number | null {
  if (!header) {
    return null
  }
  const match = /^bytes\s+\d+-\d+\/(\d+)$/i.exec(header.trim())
  if (!match) {
    return null
  }
  const total = Number(match[1])
  return Number.isSafeInteger(total) && total > 0 ? total : null
}

async function downloadFromSingleUrl(
  url: string,
  partialPath: string,
  signal: AbortSignal,
  fetcher: typeof fetch,
  onProgress?: (progress: DownloadProgress) => void
): Promise<{ totalBytes: number }> {
  let resumeOffset = await existingSize(partialPath)
  const headers: Record<string, string> = {}
  if (resumeOffset > 0) {
    headers.Range = `bytes=${resumeOffset}-`
  }

  const response = await fetcher(url, {
    headers,
    redirect: 'follow',
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)])
  })

  if (response.status === 416 && resumeOffset > 0) {
    await response.body?.cancel()
    await rm(partialPath, { force: true })
    resumeOffset = 0
    return downloadFromSingleUrl(url, partialPath, signal, fetcher, onProgress)
  }

  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error('下载服务暂时不可用，请稍后重试。')
  }

  const isPartial = response.status === 206 && resumeOffset > 0
  if (!isPartial && resumeOffset > 0) {
    // Server ignored Range and returned 200 OK; restart cleanly from 0.
    resumeOffset = 0
  }

  const contentLengthHeader = response.headers.get('content-length')
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : 0
  const rangeTotal = parseTotalFromContentRange(response.headers.get('content-range'))
  const totalBytes =
    rangeTotal ??
    (Number.isSafeInteger(contentLength) && contentLength > 0 ? resumeOffset + contentLength : 0)

  let downloadedBytes = resumeOffset
  const startedAt = Date.now()
  let lastReportAt = 0
  const writer = createWriteStream(partialPath, { flags: isPartial ? 'a' : 'w', mode: 0o600 })
  const reader = response.body.getReader()

  const emitProgress = (force = false) => {
    const now = Date.now()
    if (!force && now - lastReportAt < 120) {
      return
    }
    lastReportAt = now
    const elapsedSec = Math.max(0.1, (now - startedAt) / 1000)
    const sessionBytes = downloadedBytes - resumeOffset
    const bytesPerSec = Math.max(0, Math.round(sessionBytes / elapsedSec))
    const percent =
      totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0
    onProgress?.({ downloadedBytes, totalBytes, percent, bytesPerSec })
  }

  try {
    emitProgress(true)
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      if (value && value.byteLength > 0) {
        await new Promise<void>((resolve, reject) => {
          writer.write(value, (err) => (err ? reject(err) : resolve()))
        })
        downloadedBytes += value.byteLength
        emitProgress(false)
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.end((err?: Error | null) => (err ? reject(err) : resolve()))
    })
    emitProgress(true)
  } catch (error) {
    writer.destroy()
    await reader.cancel().catch(() => {})
    throw error
  }

  const finalSize = (await stat(partialPath)).size
  if (totalBytes > 0 && finalSize !== totalBytes) {
    throw new Error('文件下载不完整，请重试。')
  }
  return { totalBytes: totalBytes || finalSize }
}

export async function downloadWithMirrors(options: ResumableDownloadOptions): Promise<string> {
  const {
    urls,
    destination,
    signal,
    fetcher = fetch,
    minBytes = 1,
    expectedSha256,
    verifyGgufHeader = false,
    onProgress
  } = options

  signal.throwIfAborted()
  await privateToolDirectory(dirname(destination))
  const partialPath = `${destination}.partial`

  let lastError: unknown
  for (const url of urls) {
    signal.throwIfAborted()
    try {
      await downloadFromSingleUrl(url, partialPath, signal, fetcher, onProgress)
      lastError = undefined
      break
    } catch (error) {
      if (signal.aborted) {
        throw error
      }
      lastError = error
    }
  }

  if (lastError !== undefined) {
    throw new Error('网络连接失败，无法下载所需文件，请检查网络后重试。')
  }

  if (expectedSha256) {
    const actual = await computeFileSha256(partialPath)
    if (actual !== expectedSha256) {
      await rm(partialPath, { force: true })
      throw new Error('下载文件校验未通过，请重新安装。')
    }
  }

  if (verifyGgufHeader) {
    const ok = await verifyGgufFile(partialPath, minBytes)
    if (!ok) {
      await rm(partialPath, { force: true })
      throw new Error('下载的模型文件不完整或已损坏，请重新安装。')
    }
  } else {
    const size = (await stat(partialPath)).size
    if (size < minBytes) {
      await rm(partialPath, { force: true })
      throw new Error('下载的文件不完整，请重新安装。')
    }
  }

  signal.throwIfAborted()
  await rename(partialPath, destination)
  return destination
}

async function findFilesRecursively(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const results: string[] = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...(await findFilesRecursively(full)))
    } else if (entry.isFile()) {
      results.push(full)
    }
  }
  return results
}

async function chmodExtractedExecutables(dir: string, binaryName: string): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await chmodExtractedExecutables(full, binaryName)
    } else if (
      entry.isFile() &&
      !entry.isSymbolicLink() &&
      (entry.name === binaryName || entry.name.endsWith('.dylib'))
    ) {
      await chmod(full, 0o755)
    }
  }
}

export async function extractLocalEngineArchive(
  archivePath: string,
  engineDir: string,
  binaryName: string
): Promise<string> {
  const parentDir = await privateToolDirectory(dirname(engineDir))
  const stagingRoot = await mkdtemp(join(parentDir, '.llama-server-staging-'))
  try {
    await execFileAsync('/usr/bin/ditto', ['-x', '-k', archivePath, stagingRoot], {
      timeout: 60_000
    })
    const files = await findFilesRecursively(stagingRoot)
    const serverFile = files.find((file) => file.endsWith(`/${binaryName}`))
    if (!serverFile) {
      throw new Error('安装本机翻译组件失败，未找到可执行程序。')
    }
    const sourceBinDir = dirname(serverFile)
    await chmodExtractedExecutables(sourceBinDir, binaryName)
    await execFileAsync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', sourceBinDir], {
      timeout: 15_000
    }).catch(() => {})

    await assertRegularToolFile(join(sourceBinDir, binaryName))

    const existing = await lstat(engineDir).catch(() => null)
    const backupDir = existing ? `${engineDir}.backup-${Date.now()}` : null
    if (backupDir) {
      await rename(engineDir, backupDir)
    }
    try {
      await rename(sourceBinDir, engineDir)
    } catch (error) {
      if (backupDir) {
        await rename(backupDir, engineDir).catch(() => {})
      }
      throw error
    }
    if (backupDir) {
      await rm(backupDir, { recursive: true, force: true })
    }

    const targetBin = join(engineDir, binaryName)
    await assertRegularToolFile(targetBin)
    return targetBin
  } finally {
    await rm(stagingRoot, { recursive: true, force: true })
    await rm(archivePath, { force: true })
  }
}

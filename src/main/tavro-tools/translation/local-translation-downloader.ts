import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { open, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { assertRegularToolFile, privateToolDirectory } from '../tavro-tool-files'

export { extractLocalEngineArchive } from './local-translation-engine-archive'

const CONNECT_TIMEOUT_MS = 20_000
const STREAM_STALL_TIMEOUT_MS = 45_000
const GGUF_MAGIC = Buffer.from('GGUF', 'ascii')

/** Use Electron's session fetch (honors macOS system proxy & proxy auth) when inside Electron; fall back to global fetch in Node tests. */
export async function resolveDefaultFetcher(): Promise<typeof fetch> {
  if (process.versions.electron) {
    try {
      const { fetchWithSessionProxyLogin } = await import('../../host/electron-proxy-login-fetch')
      return (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return fetchWithSessionProxyLogin(url, init)
      }
    } catch {
      // Fall back to global fetch outside Electron runtime.
    }
  }
  return globalThis.fetch
}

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

  const requestController = new AbortController()
  const requestSignal = AbortSignal.any([signal, requestController.signal])
  const connectTimer = setTimeout(() => {
    requestController.abort(new Error(`连接超时 (${CONNECT_TIMEOUT_MS}ms)`))
  }, CONNECT_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetcher(url, {
      headers,
      redirect: 'follow',
      credentials: 'omit',
      signal: requestSignal
    })
  } finally {
    clearTimeout(connectTimer)
  }

  if (response.status === 416 && resumeOffset > 0) {
    await response.body?.cancel()
    await rm(partialPath, { force: true })
    resumeOffset = 0
    return downloadFromSingleUrl(url, partialPath, signal, fetcher, onProgress)
  }

  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error(`HTTP ${response.status} ${response.statusText}`.trim())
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

  let stallTimer: ReturnType<typeof setTimeout> | null = null
  const resetStallTimer = () => {
    if (stallTimer) {
      clearTimeout(stallTimer)
    }
    stallTimer = setTimeout(() => {
      requestController.abort(new Error(`下载流停滞超时 (${STREAM_STALL_TIMEOUT_MS}ms)`))
    }, STREAM_STALL_TIMEOUT_MS)
  }

  try {
    emitProgress(true)
    resetStallTimer()
    while (true) {
      requestSignal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      resetStallTimer()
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
  } finally {
    if (stallTimer) {
      clearTimeout(stallTimer)
    }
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
    fetcher: providedFetcher,
    minBytes = 1,
    expectedSha256,
    verifyGgufHeader = false,
    onProgress
  } = options

  signal.throwIfAborted()
  const fetcher = providedFetcher ?? (await resolveDefaultFetcher())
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
      console.warn(
        `[local-translation] Mirror download failed (${url}): ${
          error instanceof Error ? error.message : String(error)
        }`
      )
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

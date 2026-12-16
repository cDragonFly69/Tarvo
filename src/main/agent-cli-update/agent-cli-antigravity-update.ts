import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { chmod, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { getMainHttpClient } from '../network/http-client'
import { AGY_MANAGED_CLI } from '../antigravity/agy-managed-runtime'
import type { AgentCliUpdateProgressStage } from './agent-cli-update-progress'

const DOWNLOAD_TIMEOUT_MS = 8 * 60_000
const DOWNLOAD_STALL_TIMEOUT_MS = 2 * 60_000
const EXTRACT_TIMEOUT_MS = 2 * 60_000
const MAX_DOWNLOAD_ATTEMPTS = 2
const RETRY_DELAY_MS = 800

function isRetryableDownloadError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return true
  }
  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return true
  }
  return /aborted|timeout|timed out|econnreset|etimedout|enotfound|econnrefused|fetch failed|net::err_|socket|network/i.test(
    error.message
  )
}

async function downloadArchiveOnce(
  url: string,
  archivePath: string,
  fallbackTotalBytes: number,
  onProgress: (percent: number, stage?: AgentCliUpdateProgressStage) => void
): Promise<{ ok: true; digest: string } | { ok: false; retryable: boolean; output: string }> {
  const controller = new AbortController()
  let stalled = false
  let timedOut = false
  let stallTimer: ReturnType<typeof setTimeout> | undefined
  const armStallTimer = (): void => {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => {
      stalled = true
      controller.abort()
    }, DOWNLOAD_STALL_TIMEOUT_MS)
  }
  const totalTimer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, DOWNLOAD_TIMEOUT_MS)
  armStallTimer()
  try {
    const response = await getMainHttpClient().fetch(url, {
      signal: controller.signal
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined)
      return {
        ok: false,
        retryable: response.status >= 500 || response.status === 429 || response.status === 408,
        output: `Antigravity CLI download failed (HTTP ${response.status}).`
      }
    }
    armStallTimer()
    const headerLength = Number(response.headers.get('content-length') ?? 0)
    const totalBytes =
      Number.isFinite(headerLength) && headerLength > 0 ? headerLength : fallbackTotalBytes
    const hash = createHash('sha512')
    const writer = createWriteStream(archivePath)
    let received = 0
    let lastReported = 8
    const reader = response.body.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        if (!value || value.byteLength === 0) {
          continue
        }
        armStallTimer()
        hash.update(value)
        if (!writer.write(value)) {
          await new Promise<void>((resolve, reject) => {
            writer.once('drain', resolve)
            writer.once('error', reject)
          })
        }
        received += value.byteLength
        if (totalBytes > 0) {
          const nextPercent = Math.min(86, 8 + Math.round((received / totalBytes) * 78))
          if (nextPercent > lastReported) {
            lastReported = nextPercent
            onProgress(nextPercent, 'downloading')
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        writer.once('error', reject)
        writer.end(() => resolve())
      })
    } catch (error: unknown) {
      writer.destroy()
      throw error
    } finally {
      reader.releaseLock()
    }
    return { ok: true, digest: hash.digest('hex').toLowerCase() }
  } catch (error: unknown) {
    const output = stalled
      ? 'Antigravity CLI download stopped receiving data.'
      : timedOut
        ? 'Antigravity CLI download timed out.'
        : error instanceof Error
          ? error.message
          : String(error)
    return {
      ok: false,
      retryable: isRetryableDownloadError(error) || stalled || timedOut,
      output
    }
  } finally {
    clearTimeout(stallTimer)
    clearTimeout(totalTimer)
  }
}

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(
    (entry) => entry.isFile(),
    () => false
  )
}

/**
 * Updates a user-installed macOS/Linux `agy` binary directly from Google's signed manifest via
 * Tavro's proxy-aware HTTP client with byte-level progress, SHA-512 verification, and atomic rename.
 * Returns null when direct install is inapplicable or hits a transient download abort so the caller
 * falls back to `agy update`.
 */
export async function updateAntigravityOwnCli(
  realPath: string,
  onProgress: (percent: number, stage?: AgentCliUpdateProgressStage) => void
): Promise<{ ok: true } | { ok: false; output: string } | null> {
  if (process.platform === 'win32' || !AGY_MANAGED_CLI.available()) {
    return null
  }
  onProgress(5, 'checking')
  await AGY_MANAGED_CLI.runtime.refreshPin?.(AbortSignal.timeout(15_000)).catch(() => undefined)
  const pin = AGY_MANAGED_CLI.runtime.pin()
  if (!pin || pin.format !== 'tar.gz' || !('archiveSha512' in pin)) {
    return null
  }
  const targetDir = dirname(realPath)
  const tempDir = await mkdtemp(join(targetDir, '.agy-update-'))
  const archivePath = join(tempDir, 'agy.tar.gz')
  try {
    let downloadResult:
      | { ok: true; digest: string }
      | { ok: false; retryable: boolean; output: string } = {
      ok: false,
      retryable: true,
      output: 'Antigravity CLI download did not start.'
    }
    for (let attempt = 1; attempt <= MAX_DOWNLOAD_ATTEMPTS; attempt += 1) {
      onProgress(8, 'downloading')
      downloadResult = await downloadArchiveOnce(
        pin.url,
        archivePath,
        pin.archiveBytes ?? 0,
        onProgress
      )
      if (downloadResult.ok) {
        break
      }
      await rm(archivePath, { force: true }).catch(() => undefined)
      if (!downloadResult.retryable) {
        return { ok: false, output: downloadResult.output }
      }
      if (attempt < MAX_DOWNLOAD_ATTEMPTS) {
        await new Promise<void>((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
      }
    }
    if (!downloadResult.ok) {
      // Transient Electron fetch abort/network failure: let `agy update` run its own updater instead.
      return null
    }
    onProgress(88, 'verifying')
    if (downloadResult.digest !== pin.archiveSha512) {
      return {
        ok: false,
        output: 'Antigravity CLI download failed SHA-512 integrity verification.'
      }
    }
    onProgress(92, 'installing')
    const extract = await runProcess(
      {
        program: 'tar',
        args: ['-xzf', archivePath, '-C', tempDir],
        cwd: tempDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeoutMs: EXTRACT_TIMEOUT_MS
      },
      'tail'
    )
    if (extract.code !== 0) {
      return {
        ok: false,
        output:
          extract.stderr.trim() || extract.stdout.trim() || 'Failed to extract Antigravity archive.'
      }
    }
    const extracted = (await fileExists(join(tempDir, 'antigravity')))
      ? join(tempDir, 'antigravity')
      : (await fileExists(join(tempDir, 'agy')))
        ? join(tempDir, 'agy')
        : null
    if (!extracted) {
      return {
        ok: false,
        output: 'The Antigravity release archive did not contain an executable binary.'
      }
    }
    await chmod(extracted, 0o755)
    onProgress(96, 'installing')
    await rename(extracted, realPath)
    return { ok: true }
  } catch (error: unknown) {
    return {
      ok: false,
      output: error instanceof Error ? error.message : String(error)
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function runDirectAntigravityUpdate(
  realPath: string,
  reportProgress: (percent: number, stage?: AgentCliUpdateProgressStage) => void
): Promise<{ kind: 'ok' } | { kind: 'failed'; output: string } | { kind: 'fallback' }> {
  const direct = await updateAntigravityOwnCli(realPath, reportProgress)
  if (!direct) {
    return { kind: 'fallback' }
  }
  return direct.ok ? { kind: 'ok' } : { kind: 'failed', output: direct.output }
}

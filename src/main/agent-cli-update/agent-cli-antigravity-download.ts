// Downloads Antigravity's signed release archive with byte progress and short stall timeouts.

import { createHash } from 'node:crypto'
import { open, type FileHandle } from 'node:fs/promises'
import { fetchMainHttpClientProxied } from '../network/http-client'
import {
  formatAgentCliUpdateDuration,
  type AgentCliUpdateProgressDetails,
  type AgentCliUpdateProgressStage
} from './agent-cli-update-progress'
import { redactAgentCliUpdateCredentials } from './agent-cli-update-redaction'

export const ANTIGRAVITY_DIRECT_DOWNLOAD_BUDGET_MS = 8 * 60_000
export const ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS = 2
export const ANTIGRAVITY_RETRY_DELAY_MS = 800
export const ANTIGRAVITY_UPDATE_RETRY_HINT =
  'Check your network or proxy settings, then try again or run `agy update` in a terminal.'
const DOWNLOAD_CONNECT_TIMEOUT_MS = 30_000
const DOWNLOAD_STALL_TIMEOUT_MS = 60_000
const CANCEL_TIMEOUT_MS = 1_000
const PROGRESS_BYTES_STEP = 1024 * 1024
const PROGRESS_TIME_STEP_MS = 1_000

export type AntigravityUpdateProgress = (
  percent: number,
  stage?: AgentCliUpdateProgressStage,
  details?: AgentCliUpdateProgressDetails
) => void

export type AntigravityDownloadResult =
  | { ok: true; digest: string }
  | { ok: false; retryable: boolean; output: string }

function errorSignalText(error: unknown, depth = 0): string {
  if (depth > 3 || error === null || error === undefined) {
    return ''
  }
  if (typeof error === 'string') {
    return error
  }
  if (typeof error === 'object') {
    const parts = [String(error)]
    if ('name' in error && typeof error.name === 'string') {
      parts.push(error.name)
    }
    if ('message' in error && typeof error.message === 'string') {
      parts.push(error.message)
    }
    if ('code' in error && typeof error.code === 'string') {
      parts.push(error.code)
    }
    if ('cause' in error) {
      parts.push(errorSignalText(error.cause, depth + 1))
    }
    return parts.join(' ')
  }
  return String(error)
}

function isRetryableDownloadError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return true
  }
  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return true
  }
  const text = errorSignalText(error)
  return /aborted|timeout|timed out|econnreset|etimedout|econnrefused|enotfound|econnaborted|ehostunreach|enetunreach|eai_again|epipe|terminated|other side closed|premature close|socket hang up|unexpected end|unexpected eof|closed before|connection closed|fetch failed|net::err_|socket|network|ended early|truncated|und_err_|err_stream_premature_close/i.test(
    text
  )
}

function abortError(): Error {
  return new DOMException('Aborted', 'AbortError')
}

async function cancelWithTimeout(cancel: () => Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const pending = cancel()
    await Promise.race([
      Promise.resolve(pending).catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, CANCEL_TIMEOUT_MS)
      })
    ])
  } catch {
    // Cancellation is best-effort and bounded.
  } finally {
    clearTimeout(timer)
  }
}

function cancelBody(body: ReadableStream<Uint8Array> | null | undefined): Promise<void> {
  if (!body || body.locked) {
    return Promise.resolve()
  }
  return cancelWithTimeout(() => body.cancel())
}

function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  return cancelWithTimeout(() => reader.cancel())
}

async function writeAll(file: FileHandle, value: Uint8Array): Promise<void> {
  let offset = 0
  while (offset < value.byteLength) {
    const { bytesWritten } = await file.write(value, offset, value.byteLength - offset)
    offset += bytesWritten
  }
}

/** Rejects as soon as the signal aborts even if an underlying fetch or stream ignores it. */
function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onLateValue?: (value: T) => void
): Promise<T> {
  const deliverLate = (value: T): void => {
    try {
      onLateValue?.(value)
    } catch {
      // Late cancellation must never surface as an unhandled rejection.
    }
  }
  if (signal.aborted) {
    void promise.then(deliverLate, () => undefined)
    return Promise.reject(abortError())
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const onAbort = (): void => {
      settled = true
      reject(abortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        if (settled || signal.aborted) {
          deliverLate(value)
          return
        }
        settled = true
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        if (!settled) {
          settled = true
          reject(error)
        }
      }
    )
  })
}

export async function downloadAntigravityArchive(
  url: string,
  archivePath: string,
  fallbackTotalBytes: number,
  attemptTimeoutMs: number,
  onProgress: AntigravityUpdateProgress
): Promise<AntigravityDownloadResult> {
  const controller = new AbortController()
  let timeoutReason: 'stalled' | 'connect' | 'total' | undefined
  const connectTimeoutMs = Math.min(DOWNLOAD_CONNECT_TIMEOUT_MS, attemptTimeoutMs)
  let stallTimer: ReturnType<typeof setTimeout> | undefined
  const clearStallTimer = (): void => {
    clearTimeout(stallTimer)
    stallTimer = undefined
  }
  const armStallTimer = (): void => {
    clearStallTimer()
    stallTimer = setTimeout(() => {
      timeoutReason ??= 'stalled'
      controller.abort()
    }, DOWNLOAD_STALL_TIMEOUT_MS)
  }
  const totalTimer = setTimeout(() => {
    timeoutReason ??= 'total'
    controller.abort()
  }, attemptTimeoutMs)
  const connectTimer = setTimeout(() => {
    timeoutReason ??= 'connect'
    controller.abort()
  }, connectTimeoutMs)
  let responseBody: ReadableStream<Uint8Array> | null = null
  try {
    const response = await raceWithAbort(
      fetchMainHttpClientProxied(url, {
        redirect: 'follow',
        signal: controller.signal
      }),
      controller.signal,
      (lateResponse) => {
        void cancelBody(lateResponse.body)
      }
    )
    clearTimeout(connectTimer)
    if (!response.ok || !response.body) {
      await cancelBody(response.body)
      return {
        ok: false,
        retryable: response.status >= 500 || response.status === 429 || response.status === 408,
        output: `Antigravity CLI download failed (HTTP ${response.status}). ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
      }
    }
    responseBody = response.body
    armStallTimer()
    const headerLength = Number(response.headers.get('content-length') ?? 0)
    const contentEncoding = response.headers.get('content-encoding')?.trim().toLowerCase()
    const identityEncoding = !contentEncoding || contentEncoding === 'identity'
    const declaredBytes =
      identityEncoding && Number.isFinite(headerLength) && headerLength > 0 ? headerLength : 0
    const totalBytes = declaredBytes > 0 ? declaredBytes : fallbackTotalBytes
    const bytesDetails = (received: number): AgentCliUpdateProgressDetails => ({
      downloadedBytes: received,
      ...(totalBytes > 0 ? { totalBytes } : {})
    })
    const hash = createHash('sha512')
    const reader = responseBody.getReader()
    try {
      const file = await open(archivePath, 'w')
      try {
        let received = 0
        let lastReportedPercent = 8
        let lastReportedBytes = 0
        let lastReportedAt = Date.now()
        onProgress(8, 'downloading', bytesDetails(0))
        while (true) {
          const { done, value } = await raceWithAbort(reader.read(), controller.signal)
          if (done) {
            break
          }
          if (!value || value.byteLength === 0) {
            continue
          }
          armStallTimer()
          hash.update(value)
          await writeAll(file, value)
          if (controller.signal.aborted) {
            throw abortError()
          }
          received += value.byteLength
          const nextPercent =
            totalBytes > 0 ? Math.min(86, 8 + Math.round((received / totalBytes) * 78)) : 8
          const now = Date.now()
          if (
            nextPercent > lastReportedPercent ||
            received - lastReportedBytes >= PROGRESS_BYTES_STEP ||
            now - lastReportedAt >= PROGRESS_TIME_STEP_MS
          ) {
            lastReportedPercent = Math.max(lastReportedPercent, nextPercent)
            lastReportedBytes = received
            lastReportedAt = now
            onProgress(lastReportedPercent, 'downloading', bytesDetails(received))
          }
        }
        clearStallTimer()
        if (declaredBytes > 0 && received < declaredBytes) {
          throw new Error(
            `Antigravity CLI download ended early after ${received} of ${declaredBytes} bytes. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
          )
        }
        const finalPercent =
          totalBytes > 0 ? Math.min(86, 8 + Math.round((received / totalBytes) * 78)) : 8
        onProgress(finalPercent, 'downloading', bytesDetails(received))
      } finally {
        await file.close().catch(() => undefined)
      }
      return { ok: true, digest: hash.digest('hex').toLowerCase() }
    } catch (error: unknown) {
      await cancelReader(reader)
      throw error
    } finally {
      try {
        reader.releaseLock()
      } catch {
        // A stuck read or cancel keeps the lock; the stream was already destroyed.
      }
    }
  } catch (error: unknown) {
    await cancelBody(responseBody)
    const output =
      timeoutReason === 'stalled'
        ? `Antigravity CLI download stopped receiving data for ${DOWNLOAD_STALL_TIMEOUT_MS / 1000} seconds. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
        : timeoutReason === 'connect'
          ? `Antigravity CLI download could not connect within ${formatAgentCliUpdateDuration(connectTimeoutMs)}. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
          : timeoutReason === 'total'
            ? `Antigravity CLI download timed out after ${formatAgentCliUpdateDuration(attemptTimeoutMs)}. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
            : redactAgentCliUpdateCredentials(error)
    return {
      ok: false,
      retryable: isRetryableDownloadError(error) || timeoutReason !== undefined,
      output
    }
  } finally {
    clearTimeout(connectTimer)
    clearStallTimer()
    clearTimeout(totalTimer)
  }
}

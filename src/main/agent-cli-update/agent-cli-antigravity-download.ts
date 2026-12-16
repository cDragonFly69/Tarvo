// Downloads Antigravity's signed release archive with byte progress and short stall timeouts.

import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createWriteStream } from 'node:fs'
import { getMainHttpClient } from '../network/http-client'
import {
  formatAgentCliUpdateDuration,
  type AgentCliUpdateProgressDetails,
  type AgentCliUpdateProgressStage
} from './agent-cli-update-progress'

export const ANTIGRAVITY_DIRECT_DOWNLOAD_BUDGET_MS = 8 * 60_000
export const ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS = 2
export const ANTIGRAVITY_RETRY_DELAY_MS = 800
export const ANTIGRAVITY_UPDATE_RETRY_HINT =
  'Check your network or proxy settings, then try again or run `agy update` in a terminal.'
const DOWNLOAD_CONNECT_TIMEOUT_MS = 30_000
const DOWNLOAD_STALL_TIMEOUT_MS = 60_000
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

function isRetryableDownloadError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return true
  }
  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return true
  }
  return /aborted|timeout|timed out|econnreset|etimedout|econnrefused|enotfound|econnaborted|ehostunreach|enetunreach|eai_again|fetch failed|net::err_|socket|network|ended early|truncated|premature close|other side closed/i.test(
    error.message
  )
}

export function sanitizeAntigravityErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s@]+)@/gi, '$1***@')
}

function abortError(): Error {
  return new DOMException('Aborted', 'AbortError')
}

/** Rejects as soon as the signal aborts even if an underlying fetch or stream ignores it. */
function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => undefined)
    return Promise.reject(abortError())
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(abortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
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
  let stalled = false
  let connectTimedOut = false
  let timedOut = false
  let stallTimer: ReturnType<typeof setTimeout> | undefined
  const clearStallTimer = (): void => {
    clearTimeout(stallTimer)
    stallTimer = undefined
  }
  const armStallTimer = (): void => {
    clearStallTimer()
    stallTimer = setTimeout(() => {
      stalled = true
      controller.abort()
    }, DOWNLOAD_STALL_TIMEOUT_MS)
  }
  const connectTimer = setTimeout(
    () => {
      connectTimedOut = true
      controller.abort()
    },
    Math.min(DOWNLOAD_CONNECT_TIMEOUT_MS, attemptTimeoutMs)
  )
  const totalTimer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, attemptTimeoutMs)
  let responseBody: ReadableStream<Uint8Array> | null = null
  try {
    const response = await raceWithAbort(
      getMainHttpClient().fetch(url, {
        redirect: 'follow',
        signal: controller.signal
      }),
      controller.signal
    )
    clearTimeout(connectTimer)
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined)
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
    let writer: ReturnType<typeof createWriteStream> | undefined
    let removeWriterErrorListener: (() => void) | undefined
    let writerError: Error | undefined
    try {
      const stream = createWriteStream(archivePath)
      writer = stream
      const recordWriterError = (error: Error): void => {
        writerError ??= error
        controller.abort()
      }
      stream.on('error', recordWriterError)
      removeWriterErrorListener = () => stream.off('error', recordWriterError)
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
        if (writerError) {
          throw writerError
        }
        hash.update(value)
        if (!stream.write(value)) {
          await once(stream, 'drain', { signal: controller.signal })
        }
        if (writerError) {
          throw writerError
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
      if (writerError) {
        throw writerError
      }
      if (declaredBytes > 0 && received < declaredBytes) {
        throw new Error(
          `Antigravity CLI download ended early after ${received} of ${declaredBytes} bytes. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
        )
      }
      const finalPercent =
        totalBytes > 0 ? Math.min(86, 8 + Math.round((received / totalBytes) * 78)) : 8
      onProgress(finalPercent, 'downloading', bytesDetails(received))
      const finished = once(stream, 'finish', { signal: controller.signal })
      stream.end()
      await finished
    } catch (error: unknown) {
      writer?.destroy()
      await reader.cancel().catch(() => undefined)
      throw writerError ?? error
    } finally {
      removeWriterErrorListener?.()
      reader.releaseLock()
    }
    return { ok: true, digest: hash.digest('hex').toLowerCase() }
  } catch (error: unknown) {
    if (responseBody && !responseBody.locked) {
      await responseBody.cancel().catch(() => undefined)
    }
    const output = stalled
      ? `Antigravity CLI download stopped receiving data for ${DOWNLOAD_STALL_TIMEOUT_MS / 1000} seconds. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
      : connectTimedOut
        ? `Antigravity CLI download could not connect within ${DOWNLOAD_CONNECT_TIMEOUT_MS / 1000} seconds. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
        : timedOut
          ? `Antigravity CLI download timed out after ${formatAgentCliUpdateDuration(attemptTimeoutMs)}. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
          : sanitizeAntigravityErrorMessage(error)
    return {
      ok: false,
      retryable: isRetryableDownloadError(error) || stalled || connectTimedOut || timedOut,
      output
    }
  } finally {
    clearTimeout(connectTimer)
    clearStallTimer()
    clearTimeout(totalTimer)
  }
}

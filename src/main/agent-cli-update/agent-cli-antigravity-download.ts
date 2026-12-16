// Downloads Antigravity's signed release archive with byte progress and short stall timeouts.

import { createHash, type Hash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { fetchMainHttpClientProxied } from '../network/http-client'
import {
  abortError,
  cancelBody,
  cancelReader,
  raceWithAbort,
  writeAll
} from './agent-cli-antigravity-download-cancel'
import { isRetryableDownloadError } from './agent-cli-antigravity-download-errors'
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

export type AntigravityDownloadCheckpoint = {
  bytes: number
  hash: Hash
}

export function createAntigravityDownloadCheckpoint(): AntigravityDownloadCheckpoint {
  return { bytes: 0, hash: createHash('sha512') }
}

export type AntigravityDownloadOptions = {
  checkpoint?: AntigravityDownloadCheckpoint
  /** Whole-download start when retrying, so a final timeout reports total elapsed instead of one attempt. */
  downloadStartedAt?: number
}

type ContentRange = { start: number; end: number; total: number | null }

function parseContentRange(value: string | null): ContentRange | null {
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(value?.trim() ?? '')
  if (!match) {
    return null
  }
  const start = Number(match[1])
  const end = Number(match[2])
  const total = match[3] === '*' ? null : Number(match[3])
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end < start ||
    (total !== null && (!Number.isSafeInteger(total) || total <= end))
  ) {
    return null
  }
  return { start, end, total }
}

export async function downloadAntigravityArchive(
  url: string,
  archivePath: string,
  fallbackTotalBytes: number,
  attemptTimeoutMs: number,
  onProgress: AntigravityUpdateProgress,
  options: AntigravityDownloadOptions = {}
): Promise<AntigravityDownloadResult> {
  const checkpoint = options.checkpoint ?? createAntigravityDownloadCheckpoint()
  const resumeFrom = checkpoint.bytes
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
    const requestHeaders: Record<string, string> = { 'Accept-Encoding': 'identity' }
    if (resumeFrom > 0) {
      requestHeaders.Range = `bytes=${resumeFrom}-`
    }
    const response = await raceWithAbort(
      fetchMainHttpClientProxied(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: requestHeaders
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
    const contentRange =
      resumeFrom > 0 && response.status === 206
        ? parseContentRange(response.headers.get('content-range'))
        : null
    if (
      resumeFrom > 0 &&
      response.status === 206 &&
      (!contentRange || contentRange.start !== resumeFrom)
    ) {
      await cancelBody(responseBody)
      return {
        ok: false,
        retryable: true,
        output: `Antigravity CLI download could not resume from byte ${resumeFrom}. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
      }
    }
    if (resumeFrom > 0 && response.status !== 206) {
      // The server ignored Range and sent the whole archive; restart hashing and file from zero.
      checkpoint.bytes = 0
      checkpoint.hash = createHash('sha512')
    }
    const offset = resumeFrom > 0 && response.status === 206 ? resumeFrom : 0
    const hash = checkpoint.hash
    const headerLength = Number(response.headers.get('content-length') ?? 0)
    const contentEncoding = response.headers.get('content-encoding')?.trim().toLowerCase()
    const identityEncoding = !contentEncoding || contentEncoding === 'identity'
    const responseLength =
      identityEncoding && Number.isFinite(headerLength) && headerLength > 0 ? headerLength : 0
    const declaredRemainingBytes =
      offset > 0 && response.status === 206
        ? responseLength > 0
          ? responseLength
          : contentRange
            ? contentRange.end - contentRange.start + 1
            : 0
        : responseLength
    const totalBytes =
      offset > 0 && contentRange?.total
        ? contentRange.total
        : declaredRemainingBytes > 0
          ? offset + declaredRemainingBytes
          : fallbackTotalBytes
    const bytesDetails = (received: number): AgentCliUpdateProgressDetails => ({
      downloadedBytes: received,
      ...(totalBytes > 0 ? { totalBytes } : {})
    })
    const percentFor = (bytes: number): number =>
      totalBytes > 0 ? Math.min(86, 8 + Math.round((bytes / totalBytes) * 78)) : 8
    const reader = responseBody.getReader()
    try {
      const file = await open(archivePath, offset > 0 ? 'r+' : 'w')
      try {
        if (offset > 0) {
          await file.truncate(offset)
        }
        let received = 0
        let lastReportedPercent = 8
        let lastReportedBytes = offset
        let lastReportedAt = Date.now()
        onProgress(8, 'downloading', bytesDetails(offset))
        while (true) {
          const { done, value } = await raceWithAbort(reader.read(), controller.signal)
          if (done) {
            break
          }
          if (!value || value.byteLength === 0) {
            continue
          }
          armStallTimer()
          await writeAll(file, value, offset + received)
          hash.update(value)
          received += value.byteLength
          checkpoint.bytes = offset + received
          if (controller.signal.aborted) {
            throw abortError()
          }
          const receivedTotal = offset + received
          const nextPercent = percentFor(receivedTotal)
          const now = Date.now()
          if (
            nextPercent > lastReportedPercent ||
            receivedTotal - lastReportedBytes >= PROGRESS_BYTES_STEP ||
            now - lastReportedAt >= PROGRESS_TIME_STEP_MS
          ) {
            lastReportedPercent = Math.max(lastReportedPercent, nextPercent)
            lastReportedBytes = receivedTotal
            lastReportedAt = now
            onProgress(lastReportedPercent, 'downloading', bytesDetails(receivedTotal))
          }
        }
        clearStallTimer()
        if (declaredRemainingBytes > 0 && received < declaredRemainingBytes) {
          throw new Error(
            `Antigravity CLI download ended early after ${offset + received} of ${offset + declaredRemainingBytes} bytes. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
          )
        }
        const receivedTotal = offset + received
        onProgress(percentFor(receivedTotal), 'downloading', bytesDetails(receivedTotal))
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
            ? `Antigravity CLI download timed out after ${formatAgentCliUpdateDuration(
                Math.max(
                  attemptTimeoutMs,
                  options.downloadStartedAt === undefined
                    ? 0
                    : Date.now() - options.downloadStartedAt
                )
              )}. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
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

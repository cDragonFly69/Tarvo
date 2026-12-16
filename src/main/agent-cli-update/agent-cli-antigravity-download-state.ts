// Checkpoint, Content-Range and validator state for resumable Antigravity archive downloads.

import { createHash, type Hash } from 'node:crypto'

export type AntigravityDownloadCheckpoint = {
  bytes: number
  hash: Hash
  /** ETag or Last-Modified from the current archive version, sent as If-Range on resume. */
  validator?: string
}

export function createAntigravityDownloadCheckpoint(): AntigravityDownloadCheckpoint {
  return { bytes: 0, hash: createHash('sha512') }
}

export function resetAntigravityDownloadCheckpoint(
  checkpoint: AntigravityDownloadCheckpoint,
  validator?: string
): void {
  checkpoint.bytes = 0
  checkpoint.hash = createHash('sha512')
  checkpoint.validator = validator
}

export type AntigravityDownloadOptions = {
  checkpoint?: AntigravityDownloadCheckpoint
  /** Whole-download start when retrying, so a final timeout reports total elapsed instead of one attempt. */
  downloadStartedAt?: number
}

export type ContentRange = { start: number; end: number; total: number }

export function parseContentRange(value: string | null): ContentRange | null {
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
    total === null ||
    !Number.isSafeInteger(total) ||
    total <= end
  ) {
    return null
  }
  return { start, end, total }
}

export function responseValidator(headers: Headers): string | undefined {
  const etag = headers.get('etag')?.trim()
  if (etag && !etag.startsWith('W/')) {
    return etag
  }
  const lastModified = headers.get('last-modified')?.trim()
  return lastModified || undefined
}

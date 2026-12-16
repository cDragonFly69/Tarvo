// Bounded abort racing, stream cancellation and positional writes for Antigravity downloads.

import type { FileHandle } from 'node:fs/promises'

const CANCEL_TIMEOUT_MS = 1_000

export function abortError(): Error {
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

export function cancelBody(body: ReadableStream<Uint8Array> | null | undefined): Promise<void> {
  if (!body || body.locked) {
    return Promise.resolve()
  }
  return cancelWithTimeout(() => body.cancel())
}

export function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  return cancelWithTimeout(() => reader.cancel())
}

export async function writeAll(
  file: FileHandle,
  value: Uint8Array,
  position: number
): Promise<void> {
  let offset = 0
  while (offset < value.byteLength) {
    const { bytesWritten } = await file.write(
      value,
      offset,
      value.byteLength - offset,
      position + offset
    )
    offset += bytesWritten
  }
}

/** Rejects as soon as the signal aborts even if an underlying fetch or stream ignores it. */
export function raceWithAbort<T>(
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

import type { spawnProcess } from '@tavro/process-host'
import {
  RustMultiplexProcess,
  RUST_MULTIPLEX_DISPOSE_KILL_TIMEOUT_MS,
  RUST_MULTIPLEX_MAX_LINE_BYTES
} from './rust-multiplex-process'

export { RUST_MULTIPLEX_MAX_LINE_BYTES }

export const RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS = 5_000
const DEFAULT_REQUEST_TIMEOUT_MS = 120_000
const MAX_CANCELLED_OPEN_REQUESTS = 256

type PendingRequest = {
  id: number
  service: string
  op: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout> | null
  removeAbort: (() => void) | null
  label: string
}

type CancelledOpener = {
  service: string
  op: string
}

export type RustMultiplexRequestOptions = {
  signal?: AbortSignal
  timeoutMs?: number
}

export type RustMultiplexChannelOptions = {
  executable?: string
  spawn?: typeof spawnProcess
  maxLineBytes?: number
  defaultTimeoutMs?: number
}

type MultiplexResponse = {
  id?: unknown
  ok?: unknown
  result?: unknown
  error?: unknown
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('Request aborted')
}

function isSessionOpener(service: string, op: string): boolean {
  return (
    (service === 'claude-projection' || service === 'claude-rollups' || service === 'usage') &&
    (op === 'open' || op === 'openBatch')
  )
}

/** Request/response correlation, timeout cancellation, and bounded framing over one resident process. */
export class RustMultiplexChannel {
  private readonly process: RustMultiplexProcess
  private readonly maxLineBytes: number
  private readonly defaultTimeoutMs: number
  private pending = new Map<number, PendingRequest>()
  private cancelledOpeners = new Map<number, CancelledOpener>()
  private nextId = 1
  private disposed = false

  constructor(options: RustMultiplexChannelOptions = {}) {
    this.maxLineBytes = options.maxLineBytes ?? RUST_MULTIPLEX_MAX_LINE_BYTES
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    this.process = new RustMultiplexProcess({
      ...(options.executable ? { executable: options.executable } : {}),
      ...(options.spawn ? { spawn: options.spawn } : {}),
      maxLineBytes: this.maxLineBytes,
      onMessage: (message) => this.handleMessage(message),
      onFailure: (error) => this.rejectAllPending(error)
    })
  }

  get pid(): number | null {
    return this.process.pid
  }

  get pendingRequestCount(): number {
    return this.pending.size
  }

  request<TResult = unknown>(
    service: string,
    op: string,
    params?: unknown,
    options: RustMultiplexRequestOptions = {}
  ): Promise<TResult> {
    if (this.disposed) {
      return Promise.reject(new Error('Rust multiplex client is disposed'))
    }
    const signal = options.signal
    if (signal?.aborted) {
      return Promise.reject(abortReason(signal))
    }
    const id = this.nextId++
    const frame: Record<string, unknown> = { id, service, op }
    if (params !== undefined) {
      frame.params = params
    }
    const label = `${service}/${op}`
    const line = `${JSON.stringify(frame)}\n`
    if (Buffer.byteLength(line, 'utf8') > this.maxLineBytes) {
      return Promise.reject(
        new Error(`Rust multiplex request (${label}) exceeds ${this.maxLineBytes} byte line limit`)
      )
    }
    return new Promise<TResult>((resolve, reject) => {
      const entry: PendingRequest = {
        id,
        service,
        op,
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Multiplex envelope results are typed by the caller's service/op contract.
        resolve: (value) => resolve(value as TResult),
        reject,
        timer: null,
        removeAbort: null,
        label
      }
      const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs
      if (timeoutMs > 0 && Number.isFinite(timeoutMs)) {
        entry.timer = setTimeout(() => {
          if (!this.pending.has(id)) {
            return
          }
          this.process.fail(
            new Error(`Rust multiplex request (${label}) timed out after ${timeoutMs} ms`),
            true
          )
        }, timeoutMs)
      }
      if (signal) {
        const onAbort = (): void => {
          const active = this.pending.get(id)
          if (!active) {
            return
          }
          this.pending.delete(id)
          this.rememberCancelledOpener(active)
          this.clearPending(active)
          this.process.setActive(this.pending.size > 0)
          active.reject(abortReason(signal))
        }
        signal.addEventListener('abort', onAbort, { once: true })
        entry.removeAbort = () => signal.removeEventListener('abort', onAbort)
      }
      this.pending.set(id, entry)
      this.process.setActive(true)
      try {
        this.process.writeLine(line)
      } catch (error) {
        if (this.pending.get(id) === entry) {
          this.pending.delete(id)
          this.clearPending(entry)
          this.process.setActive(this.pending.size > 0)
        }
        entry.reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.rejectAllPending(new Error('Rust multiplex client disposed'))
    void this.process.closeGracefully(RUST_MULTIPLEX_DISPOSE_KILL_TIMEOUT_MS)
  }

  async disposeGracefully(timeoutMs = RUST_MULTIPLEX_DISPOSE_KILL_TIMEOUT_MS): Promise<void> {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.rejectAllPending(new Error('Rust multiplex client disposed'))
    await this.process.closeGracefully(timeoutMs)
  }

  private handleMessage(message: unknown): void {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      this.process.fail(new Error('Invalid Rust multiplex response envelope'), true)
      return
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Parsed JSON object is narrowed field-by-field below.
    const response = message as MultiplexResponse
    if (response.id === null || response.id === undefined) {
      const text =
        typeof response.error === 'string'
          ? response.error
          : 'Rust multiplex process reported a framing error'
      this.process.fail(new Error(text), true)
      return
    }
    if (typeof response.id !== 'number') {
      return
    }
    const entry = this.pending.get(response.id)
    if (!entry) {
      const cancelled = this.cancelledOpeners.get(response.id)
      if (cancelled) {
        this.cancelledOpeners.delete(response.id)
        if (response.ok === true) {
          this.closeLateOpenedSession(cancelled.service, response.result)
        }
      }
      return
    }
    this.pending.delete(response.id)
    this.clearPending(entry)
    this.process.setActive(this.pending.size > 0)
    if (response.ok === true) {
      entry.resolve(response.result)
      return
    }
    entry.reject(
      new Error(
        typeof response.error === 'string' && response.error.length > 0
          ? response.error
          : `Rust multiplex request (${entry.label}) failed`
      )
    )
  }

  private rememberCancelledOpener(entry: PendingRequest): void {
    if (!isSessionOpener(entry.service, entry.op)) {
      return
    }
    if (this.cancelledOpeners.size >= MAX_CANCELLED_OPEN_REQUESTS) {
      const oldest = this.cancelledOpeners.keys().next().value
      if (oldest !== undefined) {
        this.cancelledOpeners.delete(oldest)
      }
    }
    this.cancelledOpeners.set(entry.id, { service: entry.service, op: entry.op })
  }

  private closeLateOpenedSession(service: string, result: unknown): void {
    if (this.disposed || !result || typeof result !== 'object' || Array.isArray(result)) {
      return
    }
    const session: unknown = Reflect.get(result, 'session')
    if (typeof session !== 'string' || session.length === 0) {
      return
    }
    void this.request(
      service,
      'close',
      { session },
      { timeoutMs: RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS }
    ).catch(() => {
      /* session already dropped or process unavailable */
    })
  }

  private clearPending(entry: PendingRequest): void {
    if (entry.timer) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    entry.removeAbort?.()
    entry.removeAbort = null
  }

  private rejectAllPending(reason: Error): void {
    const waiters = [...this.pending.values()]
    this.pending.clear()
    this.cancelledOpeners.clear()
    for (const waiter of waiters) {
      this.clearPending(waiter)
      waiter.reject(reason)
    }
  }
}

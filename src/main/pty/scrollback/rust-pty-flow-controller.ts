import type { SubprocessHandle } from '../../daemon/sessions/session-subprocess-handle'
import {
  createRustPtyScrollbackClient,
  type ProducerPauseTransition,
  type RustPtyScrollbackClient,
  type ScrollbackSlice,
  type ScrollbackStats
} from './rust-pty-scrollback-client'

export type RustPtyFlowControllerOptions = {
  sessionId: string
  subprocess: Pick<SubprocessHandle, 'pause' | 'resume'>
  client?: RustPtyScrollbackClient
  executable?: string
  maxBytes?: number
  highWaterBytes?: number
  lowWaterBytes?: number
  failsafeMs?: number
  stallWatchdogMs?: number
  now?: () => number
}

/**
 * Host bridge driving bounded PTY scrollback and producer-pause flow control via
 * `tavro-rust runtime-pty-scrollback`.
 */
export class RustPtyFlowController {
  private readonly sessionId: string
  private readonly subprocess: Pick<SubprocessHandle, 'pause' | 'resume'>
  private readonly client: RustPtyScrollbackClient
  private readonly ownsClient: boolean
  private readonly maxBytes?: number
  private readonly highWaterBytes?: number
  private readonly lowWaterBytes?: number
  private readonly failsafeMs?: number
  private readonly stallWatchdogMs?: number
  private readonly now: () => number
  private deadlineTimer: ReturnType<typeof setTimeout> | null = null
  private onStreamStall: (() => void) | null = null
  private initialized = false
  private disposed = false

  constructor(options: RustPtyFlowControllerOptions) {
    this.sessionId = options.sessionId
    this.subprocess = options.subprocess
    this.ownsClient = !options.client
    this.client = options.client ?? createRustPtyScrollbackClient(options.executable)
    this.maxBytes = options.maxBytes
    this.highWaterBytes = options.highWaterBytes
    this.lowWaterBytes = options.lowWaterBytes
    this.failsafeMs = options.failsafeMs
    this.stallWatchdogMs = options.stallWatchdogMs
    this.now = options.now ?? (() => Date.now())
  }

  async init(): Promise<{ stats: ScrollbackStats; flow: ProducerPauseTransition }> {
    this.assertNotDisposed()
    const result = await this.client.createSession({
      sessionId: this.sessionId,
      maxBytes: this.maxBytes,
      highWaterBytes: this.highWaterBytes,
      lowWaterBytes: this.lowWaterBytes,
      failsafeMs: this.failsafeMs,
      stallWatchdogMs: this.stallWatchdogMs
    })
    this.initialized = true
    return result
  }

  async appendOutput(
    data: string,
    opts?: { canPauseStream?: boolean; onStreamStall?: () => void }
  ): Promise<{ stats: ScrollbackStats; flow: ProducerPauseTransition }> {
    await this.ensureInitialized()
    if (opts?.onStreamStall) {
      this.onStreamStall = opts.onStreamStall
    }
    const result = await this.client.append({
      sessionId: this.sessionId,
      data,
      nowMs: this.now(),
      canPauseStream: opts?.canPauseStream ?? true,
      hasStallHandler: this.onStreamStall !== null
    })
    this.applyTransition(result.flow)
    return result
  }

  async ackConsumed(bytes: number): Promise<ProducerPauseTransition> {
    await this.ensureInitialized()
    const flow = await this.client.ackConsumed(this.sessionId, bytes)
    this.applyTransition(flow)
    return flow
  }

  async pause(
    source?: 'stream',
    canPauseStream = true,
    onStreamStall?: () => void
  ): Promise<ProducerPauseTransition> {
    await this.ensureInitialized()
    if (source === 'stream' && canPauseStream && onStreamStall) {
      this.onStreamStall = onStreamStall
    }
    const flow = await this.client.pause({
      sessionId: this.sessionId,
      source: source ?? 'client',
      canPauseStream,
      hasStallHandler: this.onStreamStall !== null,
      nowMs: this.now()
    })
    this.applyTransition(flow)
    return flow
  }

  async resume(source?: 'stream'): Promise<ProducerPauseTransition> {
    await this.ensureInitialized()
    const flow = await this.client.resume(this.sessionId, source ?? 'client')
    if (source === 'stream') {
      this.onStreamStall = null
    }
    this.applyTransition(flow)
    return flow
  }

  async tick(nowMs = this.now()): Promise<ProducerPauseTransition> {
    await this.ensureInitialized()
    const flow = await this.client.tick(this.sessionId, nowMs)
    this.applyTransition(flow)
    return flow
  }

  async release(opts: { resume: boolean }): Promise<ProducerPauseTransition> {
    await this.ensureInitialized()
    this.clearDeadlineTimer()
    this.onStreamStall = null
    const flow = await this.client.release(this.sessionId, opts.resume)
    this.applyTransition(flow)
    return flow
  }

  async readTail(maxBytes?: number): Promise<ScrollbackSlice> {
    await this.ensureInitialized()
    return this.client.readTail(this.sessionId, maxBytes)
  }

  async readSlice(offset: number, maxBytes: number): Promise<ScrollbackSlice> {
    await this.ensureInitialized()
    return this.client.readSlice(this.sessionId, offset, maxBytes)
  }

  async clearScrollback(): Promise<ScrollbackStats> {
    await this.ensureInitialized()
    return this.client.clearScrollback(this.sessionId)
  }

  async getStats(): Promise<{ stats: ScrollbackStats; flow: ProducerPauseTransition }> {
    await this.ensureInitialized()
    return this.client.getStats(this.sessionId)
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.clearDeadlineTimer()
    this.onStreamStall = null
    try {
      if (this.initialized) {
        await this.client.destroySession(this.sessionId)
      }
    } finally {
      if (this.ownsClient) {
        this.client.dispose()
      }
    }
  }

  private async ensureInitialized(): Promise<void> {
    this.assertNotDisposed()
    if (!this.initialized) {
      await this.init()
    }
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error(`RustPtyFlowController (${this.sessionId}) is disposed`)
    }
  }

  private applyTransition(flow: ProducerPauseTransition): void {
    // Shed backlog before resuming the producer so a stalled consumer cannot re-flood immediately.
    if (flow.shedBacklog) {
      const handler = this.onStreamStall
      this.onStreamStall = null
      handler?.()
    }
    if (flow.action === 'pause') {
      this.subprocess.pause?.()
    } else if (flow.action === 'resume') {
      this.subprocess.resume?.()
    }
    this.reconcileDeadlineTimer(flow.nextDeadlineMs)
  }

  private reconcileDeadlineTimer(nextDeadlineMs: number | null): void {
    this.clearDeadlineTimer()
    if (this.disposed || nextDeadlineMs === null) {
      return
    }
    const delayMs = Math.max(0, nextDeadlineMs - this.now())
    this.deadlineTimer = setTimeout(() => {
      this.deadlineTimer = null
      if (this.disposed) {
        return
      }
      void this.tick(this.now()).catch(() => {
        /* worker torn down during shutdown */
      })
    }, delayMs)
    this.deadlineTimer.unref?.()
  }

  private clearDeadlineTimer(): void {
    if (this.deadlineTimer) {
      clearTimeout(this.deadlineTimer)
      this.deadlineTimer = null
    }
  }
}

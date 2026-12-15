export const NATIVE_CHAT_SHORT_WINDOW_MS = 16

export type NativeChatBatchSchedule = (flush: () => void) => () => void

function defaultSchedule(windowMs: number): NativeChatBatchSchedule {
  return (flush) => {
    const timer = setTimeout(flush, windowMs)
    return () => clearTimeout(timer)
  }
}

export type NativeChatUpdateBatcherOptions<T> = {
  onFlush: (value: T, sessionKey: string) => void
  windowMs?: number
  schedule?: NativeChatBatchSchedule
}

/** Short-window micro-batch: ordinary updates collapse into one flush, urgent updates bypass it. */
export class NativeChatUpdateBatcher<T> {
  private pending: { sessionKey: string; value: T } | null = null
  private cancelScheduled: (() => void) | null = null
  private disposed = false
  private readonly onFlush: (value: T, sessionKey: string) => void
  private readonly schedule: NativeChatBatchSchedule

  constructor(options: NativeChatUpdateBatcherOptions<T>) {
    this.onFlush = options.onFlush
    this.schedule =
      options.schedule ?? defaultSchedule(options.windowMs ?? NATIVE_CHAT_SHORT_WINDOW_MS)
  }

  /** Returns true when the update flushed synchronously. Pending data for another session is dropped. */
  submit(sessionKey: string, value: T, urgent = false): boolean {
    if (this.disposed) {
      return false
    }
    if (this.pending && this.pending.sessionKey !== sessionKey) {
      this.cancel()
    }
    if (urgent) {
      this.cancelTimer()
      this.pending = null
      this.onFlush(value, sessionKey)
      return true
    }
    this.pending = { sessionKey, value }
    if (!this.cancelScheduled) {
      this.cancelScheduled = this.schedule(() => {
        this.cancelScheduled = null
        this.flush()
      })
    }
    return false
  }

  flush(): boolean {
    if (this.disposed || !this.pending) {
      return false
    }
    const item = this.pending
    this.cancelTimer()
    this.pending = null
    this.onFlush(item.value, item.sessionKey)
    return true
  }

  cancel(): void {
    this.cancelTimer()
    this.pending = null
  }

  dispose(): void {
    this.disposed = true
    this.cancel()
  }

  private cancelTimer(): void {
    if (this.cancelScheduled) {
      const cancel = this.cancelScheduled
      this.cancelScheduled = null
      cancel()
    }
  }
}

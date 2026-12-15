import type { AcpStructuredTurnsDeps } from './acp-turn-dispatch-contract'

const DEFAULT_MAX_TRANSIENT_RETRIES = 2
const DEFAULT_TRANSIENT_RETRY_DELAY_MS = 1_200

/** Owns the single bounded backoff timer for retrying a transient transport drop on the active turn. */
export class AcpTransientRetrySchedule<TSend> {
  private timer: ReturnType<typeof setTimeout> | null = null
  private pending: { send: TSend; promptId: string } | null = null

  constructor(private readonly config: () => AcpStructuredTurnsDeps['transientRetry']) {}

  get maxRetries(): number {
    return this.config()?.maxRetries ?? DEFAULT_MAX_TRANSIENT_RETRIES
  }

  get baseDelayMs(): number {
    return this.config()?.baseDelayMs ?? DEFAULT_TRANSIENT_RETRY_DELAY_MS
  }

  has(send: TSend): boolean {
    return this.pending?.send === send
  }

  schedule(send: TSend, promptId: string, attempt: number, onDue: () => void): void {
    this.clear()
    this.pending = { send, promptId }
    this.timer = setTimeout(() => {
      this.timer = null
      this.pending = null
      onDue()
    }, this.baseDelayMs * attempt)
  }

  clear(): { send: TSend; promptId: string } | null {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const pending = this.pending
    this.pending = null
    return pending
  }
}

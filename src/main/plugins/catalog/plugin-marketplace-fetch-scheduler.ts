export const PLUGIN_MARKETPLACE_MAX_CONCURRENT_FETCHES = 1

type QueueEntry = {
  reject: (reason: unknown) => void
  start: () => void
}

export function isPluginMarketplaceAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

export function createPluginMarketplaceAbortError(): Error {
  return new DOMException('The plugin marketplace fetch was cancelled.', 'AbortError')
}

/**
 * Bounds concurrent plugin-source Git fetches, serializing the rest.
 * Why: each clone spawns several Git helpers; a burst at startup competes with first-screen work.
 */
export class PluginMarketplaceFetchScheduler {
  private readonly controller = new AbortController()
  private readonly queue: QueueEntry[] = []
  private readonly running = new Set<Promise<void>>()
  private active = 0
  private disposed = false
  private disposePromise: Promise<void> | null = null

  constructor(private readonly maxConcurrency: number = PLUGIN_MARKETPLACE_MAX_CONCURRENT_FETCHES) {
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1) {
      throw new RangeError('plugin marketplace maxConcurrency must be a positive integer')
    }
  }

  run<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.disposed) {
      return Promise.reject(createPluginMarketplaceAbortError())
    }
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        reject,
        start: () => this.startTask(task, resolve, reject)
      })
      this.drain()
    })
  }

  /** Rejects queued work immediately and aborts running work; resolves once running tasks settle. */
  dispose(): Promise<void> {
    if (this.disposePromise) {
      return this.disposePromise
    }
    this.disposed = true
    this.controller.abort()
    for (const entry of this.queue.splice(0)) {
      entry.reject(createPluginMarketplaceAbortError())
    }
    this.disposePromise = Promise.allSettled(this.running).then(() => undefined)
    return this.disposePromise
  }

  private drain(): void {
    while (!this.disposed && this.active < this.maxConcurrency && this.queue.length > 0) {
      this.queue.shift()!.start()
    }
  }

  private startTask<T>(
    task: (signal: AbortSignal) => Promise<T>,
    resolve: (value: T) => void,
    reject: (reason: unknown) => void
  ): void {
    this.active += 1
    let result: Promise<T>
    try {
      result = Promise.resolve(task(this.controller.signal))
    } catch (error) {
      result = Promise.reject(error)
    }
    const settled = result
      .then(
        (value) => {
          resolve(value)
        },
        (error) => {
          reject(error)
        }
      )
      .finally(() => {
        this.active -= 1
        this.running.delete(settled)
        this.drain()
      })
    this.running.add(settled)
  }
}

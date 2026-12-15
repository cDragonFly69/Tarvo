const WRITE_BATCH_BYTES = 64 * 1024
const MAX_IN_FLIGHT_WRITES = 2

/** Coalesces usage frames into 64 KiB writes while keeping at most two requests in flight. */
export class RustUsageWriteBatcher {
  private readonly chunks: Buffer[] = []
  private readonly inFlight = new Set<Promise<void>>()
  private bytes = 0
  private queue: Promise<void> = Promise.resolve()

  constructor(
    private readonly send: (dataBase64: string) => Promise<void>,
    private readonly currentFailure: () => Error | null
  ) {}

  get hasBufferedWrites(): boolean {
    return this.bytes > 0 || this.inFlight.size > 0
  }

  enqueue(bytes: Buffer): Promise<void> {
    this.chunks.push(bytes)
    this.bytes += bytes.length
    return this.bytes >= WRITE_BATCH_BYTES ? this.flush() : Promise.resolve()
  }

  flush(): Promise<void> {
    const run = this.queue.then(async () => {
      if (this.bytes > 0) {
        await this.drain()
      }
    })
    this.queue = run.catch(() => {})
    return run
  }

  discard(): void {
    this.chunks.length = 0
    this.bytes = 0
  }

  async waitForQueue(): Promise<void> {
    await this.queue
  }

  async prepareFinalizeData(): Promise<string | undefined> {
    await this.queue
    while (this.inFlight.size > 0) {
      await Promise.race(this.inFlight)
    }
    const failure = this.currentFailure()
    if (failure) {
      throw failure
    }
    if (this.bytes === 0) {
      return undefined
    }
    return this.take().toString('base64')
  }

  private take(): Buffer {
    const first = this.chunks[0]
    const chunk = this.chunks.length === 1 && first ? first : Buffer.concat(this.chunks, this.bytes)
    this.discard()
    return chunk
  }

  private async drain(): Promise<void> {
    while (this.bytes > 0) {
      const failure = this.currentFailure()
      if (failure) {
        this.discard()
        throw failure
      }
      if (this.inFlight.size >= MAX_IN_FLIGHT_WRITES) {
        await Promise.race(this.inFlight)
        continue
      }
      const chunk = this.take()
      let request: Promise<void>
      request = this.send(chunk.toString('base64')).finally(() => {
        this.inFlight.delete(request)
      })
      this.inFlight.add(request)
    }
  }
}

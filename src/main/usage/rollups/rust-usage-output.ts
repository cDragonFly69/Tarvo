const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

export class RustUsageOutput {
  private chunks: Buffer[] = []
  private bytes = 0

  receive(chunk: Buffer, batchPending: boolean, finalized: boolean): { value: unknown } | null {
    this.bytes += chunk.length
    if (this.bytes > MAX_OUTPUT_BYTES) {
      throw new Error('Rust usage output exceeded 256 MiB.')
    }
    this.chunks.push(chunk)
    if (!batchPending) {
      if (!finalized) {
        throw new Error('Unsolicited Rust usage output before finalization.')
      }
      return null
    }
    const newline = chunk.indexOf(10)
    if (newline === -1) {
      return null
    }
    if (newline !== chunk.length - 1) {
      throw new Error('Unexpected data after Rust usage batch response.')
    }
    const value: unknown = JSON.parse(this.take())
    return { value }
  }

  take(): string {
    return this.takeBytes().toString('utf8')
  }

  takeBytes(): Buffer {
    const raw = Buffer.concat(this.chunks, this.bytes)
    this.clear()
    return raw
  }

  clear(): void {
    this.chunks = []
    this.bytes = 0
  }
}

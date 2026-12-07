export class UsageLogPoller {
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = false

  constructor(private readonly interval: number) {}

  schedule(read: () => void): void {
    this.clear()
    if (!this.stopped) {
      this.timer = setTimeout(read, this.interval)
    }
  }

  clear(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  stop(): void {
    this.stopped = true
    this.clear()
  }
}

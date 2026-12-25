const DOWNLOAD_WINDOW_MS = 2_000

export function resolveDownloadBytes(
  routeType: 'proxied' | 'direct' | 'blocked',
  bytes: number,
  bytesReceived: number | undefined
): number {
  if (typeof bytesReceived === 'number') {
    return Math.max(0, bytesReceived)
  }
  return routeType === 'blocked' ? 0 : Math.max(0, bytes)
}

/** Computes real-time download throughput (bytes/sec) over a short sliding window. */
export class DownloadRateTracker {
  private samples: { at: number; bytes: number }[] = []

  record(bytes: number, at: number): void {
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return
    }
    this.samples.push({ at, bytes })
    if (this.samples.length > 256) {
      const cutoff = at - DOWNLOAD_WINDOW_MS
      this.samples = this.samples.filter((sample) => sample.at >= cutoff)
    }
  }

  bytesPerSec(now: number): number {
    const cutoff = now - DOWNLOAD_WINDOW_MS
    this.samples = this.samples.filter((sample) => sample.at >= cutoff)
    let total = 0
    for (const sample of this.samples) {
      if (sample.at <= now) {
        total += sample.bytes
      }
    }
    return total > 0 ? Math.round(total / (DOWNLOAD_WINDOW_MS / 1000)) : 0
  }
}

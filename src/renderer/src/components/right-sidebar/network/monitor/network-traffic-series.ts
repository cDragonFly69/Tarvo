export const TRAFFIC_WINDOW_MS = 30_000
export const TRAFFIC_IDLE_THRESHOLD_MS = 3_000
export const TRAFFIC_IDLE_FADE_MS = 300
export const TRAFFIC_GAP_MS = 12_000
const MIN_DELTA_MS = 200
const MAX_POINTS_PER_SERIES = 120
const DEFAULT_NOISE_FLOOR_BPS = 256
const CEILING_DECAY_PER_SEC = 0.92

export type TrafficRateSample = {
  at: number
  bytesPerSec: number
  /** True when a sampling gap/reset preceded this sample so the line breaks cleanly. */
  gapBefore?: boolean
}

export type TrafficSeriesSnapshot = {
  samples: readonly TrafficRateSample[]
  latestRateBps: number | null
  latestSampleAt: number | null
  /** 0 = active green, 1 = fully faded to idle gray (after ~3s continuous zero). */
  idleFade: number
  /** Stable adaptive Y-axis max in bytes/sec (fast expand, slow decay). */
  yMaxBps: number
}

type SeriesRecord = {
  samples: TrafficRateSample[]
  lastCumulativeBytes: number | null
  lastCumulativeAt: number | null
  lastNonZeroAt: number | null
  yMaxBps: number
  lastCeilingUpdateAt: number | null
}

function createRecord(): SeriesRecord {
  return {
    samples: [],
    lastCumulativeBytes: null,
    lastCumulativeAt: null,
    lastNonZeroAt: null,
    yMaxBps: DEFAULT_NOISE_FLOOR_BPS,
    lastCeilingUpdateAt: null
  }
}

export function formatLiveRate(bytesPerSec: number | null): string {
  if (bytesPerSec === null || !Number.isFinite(bytesPerSec) || bytesPerSec < 0) {
    return '—'
  }
  if (bytesPerSec === 0) {
    return '0 B/s'
  }
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
  }
  if (bytesPerSec >= 1024) {
    const kb = bytesPerSec / 1024
    return `${kb >= 10 ? Math.round(kb) : kb.toFixed(1).replace(/\.0$/, '')} KB/s`
  }
  return `${Math.round(bytesPerSec)} B/s`
}

/**
 * Bounded 30-second real time-series buffer per stable app/domain ID.
 * Computes real rates from cumulative byte deltas or ingests direct rate samples,
 * handling first-sample baseline, out-of-order/duplicate timestamps, counter resets,
 * sampling gaps, sleep resume, idle fading, and adaptive Y-axis scaling.
 */
export class NetworkTrafficSeriesStore {
  private readonly series = new Map<string, SeriesRecord>()
  private readonly listeners = new Set<() => void>()

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  notify(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }

  private getOrCreate(id: string): SeriesRecord {
    let record = this.series.get(id)
    if (!record) {
      record = createRecord()
      this.series.set(id, record)
    }
    return record
  }

  private pushSample(record: SeriesRecord, at: number, rateBps: number, gapBefore: boolean): void {
    if (!Number.isFinite(at) || at <= 0 || !Number.isFinite(rateBps)) {
      return
    }
    const safeRate = Math.max(0, rateBps)
    const last = record.samples.at(-1)
    if (last && at <= last.at) {
      // Ignore out-of-order or duplicate timestamps.
      return
    }
    const hasGap = gapBefore || (last ? at - last.at > TRAFFIC_GAP_MS : false)
    record.samples.push({ at, bytesPerSec: safeRate, ...(hasGap ? { gapBefore: true } : {}) })
    if (safeRate > 0) {
      record.lastNonZeroAt = at
    }
    if (safeRate > record.yMaxBps) {
      record.yMaxBps = safeRate
      record.lastCeilingUpdateAt = at
    }
    this.prune(record, at)
  }

  private prune(record: SeriesRecord, now: number): void {
    const cutoff = now - TRAFFIC_WINDOW_MS - 2_000
    let drop = 0
    while (drop < record.samples.length && record.samples[drop]!.at < cutoff) {
      drop++
    }
    if (drop > 0) {
      record.samples.splice(0, drop)
    }
    if (record.samples.length > MAX_POINTS_PER_SERIES) {
      record.samples.splice(0, record.samples.length - MAX_POINTS_PER_SERIES)
    }
  }

  /** Ingest a direct measured rate (bytes/sec). */
  recordRate(id: string, bytesPerSec: number, at: number): void {
    const record = this.getOrCreate(id)
    this.pushSample(record, at, bytesPerSec, false)
  }

  /**
   * Ingest a cumulative byte counter at timestamp `at`.
   * First sample or counter reset rebuilds the baseline without emitting a fake spike.
   */
  recordCumulativeBytes(id: string, bytesTotal: number, at: number): void {
    if (!Number.isFinite(bytesTotal) || bytesTotal < 0 || !Number.isFinite(at) || at <= 0) {
      return
    }
    const record = this.getOrCreate(id)
    if (record.lastCumulativeBytes === null || record.lastCumulativeAt === null) {
      // First sample: establish baseline only; emit a 0 rate anchor so the row has a valid baseline.
      record.lastCumulativeBytes = bytesTotal
      record.lastCumulativeAt = at
      this.pushSample(record, at, 0, false)
      return
    }
    if (at <= record.lastCumulativeAt) {
      // Out-of-order or duplicate timestamp: ignore safely.
      return
    }
    const deltaMs = at - record.lastCumulativeAt
    if (bytesTotal < record.lastCumulativeBytes) {
      // Counter reset or process restart: rebuild baseline and mark gap.
      record.lastCumulativeBytes = bytesTotal
      record.lastCumulativeAt = at
      this.pushSample(record, at, 0, true)
      return
    }
    if (deltaMs > TRAFFIC_GAP_MS) {
      // Long sampling gap or sleep resume: do not smear bytes across the gap; rebuild baseline.
      record.lastCumulativeBytes = bytesTotal
      record.lastCumulativeAt = at
      this.pushSample(record, at, 0, true)
      return
    }
    if (deltaMs < MIN_DELTA_MS) {
      return
    }
    const rateBps = ((bytesTotal - record.lastCumulativeBytes) * 1000) / deltaMs
    record.lastCumulativeBytes = bytesTotal
    record.lastCumulativeAt = at
    this.pushSample(record, at, rateBps, false)
  }

  /**
   * Seed initial series from normalized 1-second activity buckets (0..1) when no
   * cumulative-delta samples have been collected yet, preserving recent peaks.
   */
  seedFromActivityBuckets(
    id: string,
    buckets: readonly number[] | undefined,
    sampledAt: number
  ): void {
    if (!Array.isArray(buckets) || buckets.length === 0 || !Number.isFinite(sampledAt)) {
      return
    }
    const record = this.getOrCreate(id)
    if (record.samples.length > 0) {
      return
    }
    const bucketMs = 1_000
    const start = sampledAt - (buckets.length - 1) * bucketMs
    for (let i = 0; i < buckets.length; i++) {
      const normalized = buckets[i] ?? 0
      if (!Number.isFinite(normalized) || normalized < 0) {
        continue
      }
      // Inverse of main-process log10 scale: 0 => 0 B/s, >0 => approximate bytes/sec.
      const rateBps =
        normalized <= 0
          ? 0
          : Math.max(0, 200 * (10 ** (Math.max(0, normalized - 0.25) / 0.225) - 1))
      this.pushSample(record, start + i * bucketMs, rateBps, false)
    }
  }

  /** Returns a read-only snapshot for rendering at `now` with adaptive Y-ceiling and idle fade. */
  getSnapshot(id: string, now: number): TrafficSeriesSnapshot {
    const record = this.series.get(id)
    if (!record || record.samples.length === 0) {
      return {
        samples: [],
        latestRateBps: null,
        latestSampleAt: null,
        idleFade: 1,
        yMaxBps: DEFAULT_NOISE_FLOOR_BPS
      }
    }
    const windowStart = now - TRAFFIC_WINDOW_MS
    const visible = record.samples.filter((sample) => sample.at >= windowStart && sample.at <= now)
    const latest = record.samples.at(-1)!

    // Adaptive ceiling: expand immediately on peak, decay slowly when peak drops.
    let windowPeak = DEFAULT_NOISE_FLOOR_BPS
    for (const sample of visible) {
      if (sample.bytesPerSec > windowPeak) {
        windowPeak = sample.bytesPerSec
      }
    }
    if (windowPeak >= record.yMaxBps) {
      record.yMaxBps = windowPeak
    } else if (record.lastCeilingUpdateAt !== null && now > record.lastCeilingUpdateAt) {
      const elapsedSec = Math.min(5, (now - record.lastCeilingUpdateAt) / 1000)
      const decayed = record.yMaxBps * CEILING_DECAY_PER_SEC ** elapsedSec
      record.yMaxBps = Math.max(windowPeak, DEFAULT_NOISE_FLOOR_BPS, decayed)
    }
    record.lastCeilingUpdateAt = now

    // Idle fade: 0 while active; ramps 0 -> 1 over 300ms after 3s of continuous real zero.
    let idleFade = 1
    if (record.lastNonZeroAt !== null && now >= record.lastNonZeroAt) {
      const silentMs = now - record.lastNonZeroAt
      idleFade =
        silentMs < TRAFFIC_IDLE_THRESHOLD_MS
          ? 0
          : Math.min(1, (silentMs - TRAFFIC_IDLE_THRESHOLD_MS) / TRAFFIC_IDLE_FADE_MS)
    }

    return {
      samples: visible,
      latestRateBps: latest.bytesPerSec,
      latestSampleAt: latest.at,
      idleFade,
      yMaxBps: record.yMaxBps
    }
  }

  /** Remove series no longer present in the UI to prevent unbounded memory growth. */
  retainOnly(activeIds: ReadonlySet<string>): void {
    for (const key of this.series.keys()) {
      if (!activeIds.has(key)) {
        this.series.delete(key)
      }
    }
  }

  clear(): void {
    this.series.clear()
    this.listeners.clear()
  }
}

export type SparklineSegment = readonly { x: number; y: number }[]

/**
 * Projects a 30s time-series window into polyline segments (breaking across gaps)
 * with peak-preserving downsampling when point density exceeds pixel columns.
 */
export function buildSparklineSegments(
  samples: readonly TrafficRateSample[],
  now: number,
  width: number,
  height: number,
  yMaxBps: number
): { segments: readonly SparklineSegment[]; endPoint: { x: number; y: number } | null } {
  if (samples.length === 0 || width <= 0 || height <= 0) {
    return { segments: [], endPoint: null }
  }
  const windowStart = now - TRAFFIC_WINDOW_MS
  const padTop = 3
  const padBottom = 3
  const usableHeight = Math.max(1, height - padTop - padBottom)
  const ceiling = Math.max(DEFAULT_NOISE_FLOOR_BPS, yMaxBps)

  const segments: { x: number; y: number }[][] = []
  let current: { x: number; y: number }[] = []

  for (const sample of samples) {
    if (sample.at < windowStart || sample.at > now) {
      continue
    }
    if (sample.gapBefore && current.length > 0) {
      segments.push(current)
      current = []
    }
    const x = ((sample.at - windowStart) / TRAFFIC_WINDOW_MS) * width
    const ratio = Math.max(0, Math.min(1, sample.bytesPerSec / ceiling))
    const y = height - padBottom - ratio * usableHeight
    current.push({ x, y })
  }
  if (current.length > 0) {
    segments.push(current)
  }

  // Peak-preserving bucket reduction if any segment has more points than pixel columns.
  const reduced = segments.map((segment) => {
    if (segment.length <= width) {
      return segment
    }
    const out: { x: number; y: number }[] = []
    const bucketWidth = width / Math.max(1, Math.floor(width / 2))
    let bucketStart = 0
    while (bucketStart < segment.length) {
      const startX = segment[bucketStart]!.x
      let peak = segment[bucketStart]!
      let endIdx = bucketStart + 1
      while (endIdx < segment.length && segment[endIdx]!.x - startX < bucketWidth) {
        if (segment[endIdx]!.y < peak.y) {
          peak = segment[endIdx]!
        }
        endIdx++
      }
      out.push(peak)
      bucketStart = endIdx
    }
    const last = segment.at(-1)!
    if (out.at(-1) !== last) {
      out.push(last)
    }
    return out
  })

  const lastSegment = reduced.at(-1)
  const endPoint = lastSegment && lastSegment.length > 0 ? lastSegment.at(-1)! : null

  return { segments: reduced, endPoint }
}

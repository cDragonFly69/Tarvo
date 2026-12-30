import { describe, expect, it } from 'vitest'
import {
  buildSparklineSegments,
  formatLiveRate,
  NetworkTrafficSeriesStore,
  TRAFFIC_GAP_MS,
  TRAFFIC_IDLE_FADE_MS,
  TRAFFIC_IDLE_THRESHOLD_MS
} from './network-traffic-series'

describe('NetworkTrafficSeriesStore', () => {
  it('computes real byte/sec rates from cumulative deltas without spiking on first sample', () => {
    const store = new NetworkTrafficSeriesStore()
    const t0 = 1_700_000_000_000
    // First sample establishes baseline with 0 rate even if cumulative bytes is large.
    store.recordCumulativeBytes('agent:claude', 50 * 1024 * 1024, t0)
    expect(store.getSnapshot('agent:claude', t0).latestRateBps).toBe(0)

    // 2 seconds later, +20 KB => 10 KB/s = 10240 B/s.
    store.recordCumulativeBytes('agent:claude', 50 * 1024 * 1024 + 20 * 1024, t0 + 2_000)
    expect(store.getSnapshot('agent:claude', t0 + 2_000).latestRateBps).toBeCloseTo(10_240, 1)
  })

  it('ignores out-of-order/duplicate timestamps and breaks cleanly on counter resets & sleep gaps', () => {
    const store = new NetworkTrafficSeriesStore()
    const t0 = 1_700_000_000_000
    store.recordCumulativeBytes('agent:codex', 10_000, t0)
    store.recordCumulativeBytes('agent:codex', 20_000, t0 + 1_000)
    // Duplicate & out-of-order timestamps must be ignored.
    store.recordCumulativeBytes('agent:codex', 99_000, t0 + 1_000)
    store.recordCumulativeBytes('agent:codex', 99_000, t0 + 500)
    expect(store.getSnapshot('agent:codex', t0 + 1_000).latestRateBps).toBeCloseTo(10_000, 1)

    // Counter reset (process restart): bytes drops from 20_000 to 500 -> 0 B/s with gapBefore.
    store.recordCumulativeBytes('agent:codex', 500, t0 + 2_000)
    const afterReset = store.getSnapshot('agent:codex', t0 + 2_000)
    expect(afterReset.latestRateBps).toBe(0)
    expect(afterReset.samples.at(-1)?.gapBefore).toBe(true)

    // Normal 6.5s low-frequency poll interval (5s poll + >1s proxy RTT) must NOT be treated as a gap.
    store.recordCumulativeBytes('agent:codex', 7_000, t0 + 8_500)
    const afterNormalPoll = store.getSnapshot('agent:codex', t0 + 8_500)
    expect(afterNormalPoll.samples.at(-1)?.gapBefore).toBeUndefined()
    expect(afterNormalPoll.latestRateBps).toBeCloseTo(1_000, 1)

    // Sleep / long sampling gap (> TRAFFIC_GAP_MS): rebuilds baseline with gapBefore.
    const afterSleepAt = t0 + 8_500 + TRAFFIC_GAP_MS + 2_000
    store.recordCumulativeBytes('agent:codex', 50_000, afterSleepAt)
    const afterGap = store.getSnapshot('agent:codex', afterSleepAt)
    expect(afterGap.latestRateBps).toBe(0)
    expect(afterGap.samples.at(-1)?.gapBefore).toBe(true)

    // Polyline builder splits across gaps into separate segments.
    const { segments } = buildSparklineSegments(
      afterGap.samples,
      afterSleepAt,
      78,
      22,
      afterGap.yMaxBps
    )
    expect(segments.length).toBeGreaterThanOrEqual(2)
  })

  it('fades idleFade from 0 to 1 after ~3s of continuous real zero traffic', () => {
    const store = new NetworkTrafficSeriesStore()
    const t0 = 1_700_000_000_000
    store.recordRate('agent:grok', 8_192, t0)
    store.recordRate('agent:grok', 0, t0 + 1_000)

    expect(store.getSnapshot('agent:grok', t0 + 2_000).idleFade).toBe(0)
    const midFade = store.getSnapshot(
      'agent:grok',
      t0 + TRAFFIC_IDLE_THRESHOLD_MS + TRAFFIC_IDLE_FADE_MS / 2
    ).idleFade
    expect(midFade).toBeGreaterThan(0.3)
    expect(midFade).toBeLessThan(0.7)
    expect(
      store.getSnapshot('agent:grok', t0 + TRAFFIC_IDLE_THRESHOLD_MS + TRAFFIC_IDLE_FADE_MS)
        .idleFade
    ).toBe(1)
  })

  it('evicts inactive series on retainOnly and formats rates cleanly', () => {
    const store = new NetworkTrafficSeriesStore()
    const t0 = 1_700_000_000_000
    store.recordRate('agent:a', 512, t0)
    store.recordRate('agent:b', 2048, t0)
    store.retainOnly(new Set(['agent:a']))
    expect(store.getSnapshot('agent:a', t0).latestRateBps).toBe(512)
    expect(store.getSnapshot('agent:b', t0).latestRateBps).toBeNull()

    expect(formatLiveRate(null)).toBe('—')
    expect(formatLiveRate(0)).toBe('0 B/s')
    expect(formatLiveRate(1536)).toBe('1.5 KB/s')
    expect(formatLiveRate(2.5 * 1024 * 1024)).toBe('2.5 MB/s')
  })
})

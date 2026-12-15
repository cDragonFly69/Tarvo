import { performance } from 'node:perf_hooks'
import type { NativeChatMessage } from '../../../../src/shared/native-chat/native-chat-types'

type VirtualEvent = { at: number; order: number; run: (now: number) => void }

export class VirtualLoop {
  now = 0
  private order = 0
  private readonly events: VirtualEvent[] = []
  private readonly cancelled = new Set<number>()
  workMs = 0

  scheduleAt(at: number, run: (now: number) => void): () => void {
    const event: VirtualEvent = { at, order: this.order, run }
    this.order += 1
    this.events.push(event)
    return () => this.cancelled.add(event.order)
  }

  scheduleDelay(delay: number, run: (now: number) => void): () => void {
    return this.scheduleAt(this.now + delay, run)
  }

  run(): void {
    while (this.events.length > 0) {
      let bestIndex = 0
      for (let index = 1; index < this.events.length; index += 1) {
        const candidate = this.events[index]!
        const best = this.events[bestIndex]!
        if (candidate.at < best.at || (candidate.at === best.at && candidate.order < best.order)) {
          bestIndex = index
        }
      }
      const event = this.events.splice(bestIndex, 1)[0]!
      if (this.cancelled.delete(event.order)) {
        continue
      }
      this.now = Math.max(this.now, event.at)
      const started = performance.now()
      event.run(this.now)
      const elapsed = performance.now() - started
      this.workMs += elapsed
      this.now += elapsed
    }
  }
}

export function percentile(samples: readonly number[], rank: number): number {
  if (samples.length === 0) {
    return 0
  }
  const sorted = [...samples].sort((left, right) => left - right)
  return sorted[Math.min(sorted.length - 1, Math.floor(rank * (sorted.length - 1)))] ?? 0
}

/** Reads every folded row's lazy blocks array at a simulated render commit/flush point. */
export function readRenderedBlockCount(rows: readonly NativeChatMessage[]): number {
  let blocks = 0
  for (const row of rows) {
    blocks += row.blocks.length
  }
  return blocks
}

export type TimingSummary = {
  totalMs: number
  appendP50Ms: number
  appendP95Ms: number
  updateP50Ms: number
  updateP95Ms: number
  flushes: number
  renderedRows: number
  renderedBlocks: number
}

export function summarizeTiming(args: {
  totalMs: number
  appends: readonly number[]
  updates: readonly number[]
  flushes: number
  renderedRows: number
  renderedBlocks: number
}): TimingSummary {
  return {
    totalMs: args.totalMs,
    appendP50Ms: percentile(args.appends, 0.5),
    appendP95Ms: percentile(args.appends, 0.95),
    updateP50Ms: percentile(args.updates, 0.5),
    updateP95Ms: percentile(args.updates, 0.95),
    flushes: args.flushes,
    renderedRows: args.renderedRows,
    renderedBlocks: args.renderedBlocks
  }
}

export type LatencyResult = {
  inputEvents: number
  inputP50Ms: number
  inputP95Ms: number
  inputMaxMs: number
  totalWorkMs: number
  flushes: number
  renderedRows: number
  renderedBlocks: number
}

export function summarizeLatency(
  loop: VirtualLoop,
  latencies: readonly number[],
  flushes = 0,
  renderedRows = 0,
  renderedBlocks = 0
): LatencyResult {
  return {
    inputEvents: latencies.length,
    inputP50Ms: percentile(latencies, 0.5),
    inputP95Ms: percentile(latencies, 0.95),
    inputMaxMs: latencies.length > 0 ? Math.max(...latencies) : 0,
    totalWorkMs: loop.workMs,
    flushes,
    renderedRows,
    renderedBlocks
  }
}

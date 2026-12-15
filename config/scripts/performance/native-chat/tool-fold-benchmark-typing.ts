import { performance } from 'node:perf_hooks'
import type { NativeChatMessage } from '../../../../src/shared/native-chat/native-chat-types'
import { nativeChatToolFoldKind } from '../../../../src/shared/native-chat/tools/native-chat-tool-fold'
import { IncrementalToolFold } from '../../../../src/shared/native-chat/tools/native-chat-tool-fold-incremental'
import {
  NATIVE_CHAT_SHORT_WINDOW_MS,
  NativeChatUpdateBatcher
} from '../../../../src/shared/native-chat/transcript/streaming/native-chat-update-batcher'
import { legacyFoldToolMessages } from './tool-fold-legacy-baseline'
import {
  buildActiveHead,
  buildHistoryPrefix,
  buildToolCalls,
  type ToolCallFixture
} from './tool-fold-benchmark-fixture'
import { percentile } from './tool-fold-benchmark-scenarios'

type VirtualEvent = { at: number; order: number; run: (now: number) => void }

class VirtualLoop {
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

type LatencyResult = {
  inputEvents: number
  inputP50Ms: number
  inputP95Ms: number
  inputMaxMs: number
  totalWorkMs: number
  flushes: number
  renderedRows: number
}

function summarizeLatency(
  loop: VirtualLoop,
  latencies: number[],
  flushes = 0,
  renderedRows = 0
): LatencyResult {
  return {
    inputEvents: latencies.length,
    inputP50Ms: percentile(latencies, 0.5),
    inputP95Ms: percentile(latencies, 0.95),
    inputMaxMs: latencies.length > 0 ? Math.max(...latencies) : 0,
    totalWorkMs: loop.workMs,
    flushes,
    renderedRows
  }
}

function scheduleInputs(loop: VirtualLoop, endAt: number, latencies: number[]): void {
  for (let due = 3; due <= endAt; due += 8) {
    loop.scheduleAt(due, (now) => {
      latencies.push(Math.max(0, now - due))
    })
  }
}

function runLegacyTyping(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[],
  scope: 'full' | 'last-group'
): LatencyResult {
  const loop = new VirtualLoop()
  const messages = scope === 'full' ? [...prefix, head] : [head]
  const endAt = calls.length * 2
  calls.forEach(({ running, done }, index) => {
    loop.scheduleAt(index * 2, () => {
      messages.push(running)
      legacyFoldToolMessages(messages)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      messages[messages.length - 1] = done
      legacyFoldToolMessages(messages)
    })
  })
  const latencies: number[] = []
  scheduleInputs(loop, endAt, latencies)
  loop.run()
  return summarizeLatency(loop, latencies)
}

function runBatchedTyping(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[]
): LatencyResult {
  const loop = new VirtualLoop()
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  for (const message of prefix) {
    folder.append(message)
  }
  folder.append(head)
  let flushes = 0
  let renderedRows = 0
  const batcher = new NativeChatUpdateBatcher<IncrementalToolFold>({
    schedule: (flush) =>
      loop.scheduleDelay(NATIVE_CHAT_SHORT_WINDOW_MS, () => {
        flush()
      }),
    onFlush: (value) => {
      flushes += 1
      renderedRows = value.projection().rows.length
    }
  })
  calls.forEach(({ running, done }, index) => {
    loop.scheduleAt(index * 2, () => {
      folder.append(running, 'tool')
      batcher.submit('session', folder)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      folder.replace(running, done, 'tool')
      batcher.submit('session', folder)
    })
  })
  const latencies: number[] = []
  scheduleInputs(loop, calls.length * 2, latencies)
  loop.run()
  batcher.flush()
  return summarizeLatency(loop, latencies, flushes, renderedRows)
}

export function runTypingBenchmark(toolCalls = 1000) {
  const prefix = buildHistoryPrefix(100)
  const head = buildActiveHead()
  const calls = buildToolCalls(toolCalls)
  return {
    toolCalls,
    inputIntervalMs: 8,
    batchWindowMs: NATIVE_CHAT_SHORT_WINDOW_MS,
    beforeFull: runLegacyTyping(prefix, head, calls, 'full'),
    beforeLastGroup: runLegacyTyping(prefix, head, calls, 'last-group'),
    afterIncrementalBatched: runBatchedTyping(prefix, head, calls)
  }
}

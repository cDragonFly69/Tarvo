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
import {
  readRenderedBlockCount,
  summarizeLatency,
  VirtualLoop
} from './tool-fold-benchmark-virtual-loop'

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
) {
  const loop = new VirtualLoop()
  const messages = scope === 'full' ? [...prefix, head] : [head]
  let renderedRows = 0
  let renderedBlocks = 0
  calls.forEach(({ running, done }, index) => {
    loop.scheduleAt(index * 2, () => {
      messages.push(running)
      const rows = legacyFoldToolMessages(messages)
      renderedRows = rows.length
      renderedBlocks = readRenderedBlockCount(rows)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      messages[messages.length - 1] = done
      const rows = legacyFoldToolMessages(messages)
      renderedRows = rows.length
      renderedBlocks = readRenderedBlockCount(rows)
    })
  })
  const latencies: number[] = []
  scheduleInputs(loop, calls.length * 2, latencies)
  loop.run()
  return summarizeLatency(loop, latencies, 0, renderedRows, renderedBlocks)
}

function runIncrementalTyping(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[]
) {
  const loop = new VirtualLoop()
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  for (const message of prefix) {
    folder.append(message)
  }
  folder.append(head)
  let renderedRows = 0
  let renderedBlocks = 0
  calls.forEach(({ running, done }, index) => {
    loop.scheduleAt(index * 2, () => {
      folder.append(running, 'tool')
      const rows = folder.projection().rows
      renderedRows = rows.length
      renderedBlocks = readRenderedBlockCount(rows)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      if (!folder.replace(running, done, 'tool')) {
        throw new Error(`Incremental replace failed for ${running.id}`)
      }
      const rows = folder.projection().rows
      renderedRows = rows.length
      renderedBlocks = readRenderedBlockCount(rows)
    })
  })
  const latencies: number[] = []
  scheduleInputs(loop, calls.length * 2, latencies)
  loop.run()
  return summarizeLatency(loop, latencies, 0, renderedRows, renderedBlocks)
}

function runLegacyBatchedTyping(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[],
  scope: 'full' | 'last-group'
) {
  const loop = new VirtualLoop()
  const messages = scope === 'full' ? [...prefix, head] : [head]
  let flushes = 0
  let renderedRows = 0
  let renderedBlocks = 0
  const batcher = new NativeChatUpdateBatcher<readonly NativeChatMessage[]>({
    schedule: (flush) =>
      loop.scheduleDelay(NATIVE_CHAT_SHORT_WINDOW_MS, () => {
        flush()
      }),
    onFlush: (value) => {
      flushes += 1
      const rows = legacyFoldToolMessages(value)
      renderedRows = rows.length
      renderedBlocks = readRenderedBlockCount(rows)
    }
  })
  calls.forEach(({ running, done }, index) => {
    loop.scheduleAt(index * 2, () => {
      messages.push(running)
      batcher.submit('session', messages)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      messages[messages.length - 1] = done
      batcher.submit('session', messages)
    })
  })
  const latencies: number[] = []
  scheduleInputs(loop, calls.length * 2, latencies)
  loop.run()
  batcher.cancel()
  return summarizeLatency(loop, latencies, flushes, renderedRows, renderedBlocks)
}

function runIncrementalBatchedTyping(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[]
) {
  const loop = new VirtualLoop()
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  for (const message of prefix) {
    folder.append(message)
  }
  folder.append(head)
  let flushes = 0
  let renderedRows = 0
  let renderedBlocks = 0
  const batcher = new NativeChatUpdateBatcher<IncrementalToolFold>({
    schedule: (flush) =>
      loop.scheduleDelay(NATIVE_CHAT_SHORT_WINDOW_MS, () => {
        flush()
      }),
    onFlush: (value) => {
      flushes += 1
      const rows = value.projection().rows
      renderedRows = rows.length
      renderedBlocks = readRenderedBlockCount(rows)
    }
  })
  calls.forEach(({ running, done }, index) => {
    loop.scheduleAt(index * 2, () => {
      folder.append(running, 'tool')
      batcher.submit('session', folder)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      if (!folder.replace(running, done, 'tool')) {
        throw new Error(`Incremental replace failed for ${running.id}`)
      }
      batcher.submit('session', folder)
    })
  })
  const latencies: number[] = []
  scheduleInputs(loop, calls.length * 2, latencies)
  loop.run()
  batcher.cancel()
  return summarizeLatency(loop, latencies, flushes, renderedRows, renderedBlocks)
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
    incrementalOnly: runIncrementalTyping(prefix, head, calls),
    batchOnlyLegacyFull: runLegacyBatchedTyping(prefix, head, calls, 'full'),
    batchOnlyLegacyLastGroup: runLegacyBatchedTyping(prefix, head, calls, 'last-group'),
    incrementalBatched: runIncrementalBatchedTyping(prefix, head, calls)
  }
}

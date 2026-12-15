import { performance } from 'node:perf_hooks'
import { isDeepStrictEqual } from 'node:util'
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
  summarizeTiming,
  VirtualLoop,
  type TimingSummary
} from './tool-fold-benchmark-virtual-loop'

function runLegacyBaseline(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[],
  scope: 'full' | 'last-group'
): TimingSummary {
  const active = scope === 'full' ? [...prefix, head] : [head]
  const appends: number[] = []
  const updates: number[] = []
  let renderedRows = 0
  let renderedBlocks = 0
  const started = performance.now()
  for (const { running, done } of calls) {
    active.push(running)
    let at = performance.now()
    const rows = legacyFoldToolMessages(active)
    renderedRows = rows.length
    renderedBlocks = readRenderedBlockCount(rows)
    appends.push(performance.now() - at)
    active[active.length - 1] = done
    at = performance.now()
    const revised = legacyFoldToolMessages(active)
    renderedRows = revised.length
    renderedBlocks = readRenderedBlockCount(revised)
    updates.push(performance.now() - at)
  }
  return summarizeTiming({
    totalMs: performance.now() - started,
    appends,
    updates,
    flushes: 0,
    renderedRows,
    renderedBlocks
  })
}

function runIncrementalOnly(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[]
): TimingSummary {
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  for (const message of prefix) {
    folder.append(message)
  }
  folder.append(head)
  const appends: number[] = []
  const updates: number[] = []
  let renderedRows = 0
  let renderedBlocks = 0
  const started = performance.now()
  for (const { running, done } of calls) {
    let at = performance.now()
    folder.append(running, 'tool')
    const rows = folder.projection().rows
    renderedRows = rows.length
    renderedBlocks = readRenderedBlockCount(rows)
    appends.push(performance.now() - at)
    at = performance.now()
    if (!folder.replace(running, done, 'tool')) {
      throw new Error(`Incremental replace failed for ${running.id}`)
    }
    const revised = folder.projection().rows
    renderedRows = revised.length
    renderedBlocks = readRenderedBlockCount(revised)
    updates.push(performance.now() - at)
  }
  return summarizeTiming({
    totalMs: performance.now() - started,
    appends,
    updates,
    flushes: 0,
    renderedRows,
    renderedBlocks
  })
}

function runBatchedLegacyFold(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[],
  scope: 'full' | 'last-group'
): TimingSummary {
  const loop = new VirtualLoop()
  const messages = scope === 'full' ? [...prefix, head] : [head]
  const appends: number[] = []
  const updates: number[] = []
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
      const at = performance.now()
      messages.push(running)
      batcher.submit('session', messages)
      appends.push(performance.now() - at)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      const at = performance.now()
      messages[messages.length - 1] = done
      batcher.submit('session', messages)
      updates.push(performance.now() - at)
    })
  })
  loop.run()
  batcher.cancel()
  return summarizeTiming({
    totalMs: loop.workMs,
    appends,
    updates,
    flushes,
    renderedRows,
    renderedBlocks
  })
}

function runBatchedIncrementalFold(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[]
): TimingSummary {
  const loop = new VirtualLoop()
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  for (const message of prefix) {
    folder.append(message)
  }
  folder.append(head)
  const appends: number[] = []
  const updates: number[] = []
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
      const at = performance.now()
      folder.append(running, 'tool')
      batcher.submit('session', folder)
      appends.push(performance.now() - at)
    })
    loop.scheduleAt(index * 2 + 1, () => {
      const at = performance.now()
      if (!folder.replace(running, done, 'tool')) {
        throw new Error(`Incremental replace failed for ${running.id}`)
      }
      batcher.submit('session', folder)
      updates.push(performance.now() - at)
    })
  })
  loop.run()
  batcher.cancel()
  return summarizeTiming({
    totalMs: loop.workMs,
    appends,
    updates,
    flushes,
    renderedRows,
    renderedBlocks
  })
}

function checkFoldParity(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[]
): { checks: number; parity: boolean } {
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  const messages = [...prefix]
  for (const message of messages) {
    folder.append(message)
  }
  messages.push(head)
  folder.append(head)
  let checks = 0
  for (const { running, done } of calls) {
    messages.push(running)
    folder.append(running, 'tool')
    const actual = folder.projection().rows
    readRenderedBlockCount(actual)
    const expected = legacyFoldToolMessages(messages)
    readRenderedBlockCount(expected)
    if (!isDeepStrictEqual(actual, expected)) {
      return { checks, parity: false }
    }
    checks += 1
    messages[messages.length - 1] = done
    if (!folder.replace(running, done, 'tool')) {
      return { checks, parity: false }
    }
    const revised = folder.projection().rows
    readRenderedBlockCount(revised)
    const revisedExpected = legacyFoldToolMessages(messages)
    readRenderedBlockCount(revisedExpected)
    if (!isDeepStrictEqual(revised, revisedExpected)) {
      return { checks, parity: false }
    }
    checks += 1
  }
  return { checks, parity: true }
}

export function runFoldBenchmark(toolCalls = 1000) {
  const prefix = buildHistoryPrefix(100)
  const head = buildActiveHead()
  const calls = buildToolCalls(toolCalls)
  return {
    toolCalls,
    operations: toolCalls * 2,
    historyPrefixMessages: prefix.length,
    beforeFull: runLegacyBaseline(prefix, head, calls, 'full'),
    beforeLastGroup: runLegacyBaseline(prefix, head, calls, 'last-group'),
    incrementalOnly: runIncrementalOnly(prefix, head, calls),
    batchOnlyLegacyFull: runBatchedLegacyFold(prefix, head, calls, 'full'),
    batchOnlyLegacyLastGroup: runBatchedLegacyFold(prefix, head, calls, 'last-group'),
    incrementalBatched: runBatchedIncrementalFold(prefix, head, calls),
    parity: checkFoldParity(prefix, head, calls)
  }
}

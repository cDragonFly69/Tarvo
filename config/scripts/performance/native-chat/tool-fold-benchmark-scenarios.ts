import { performance } from 'node:perf_hooks'
import { isDeepStrictEqual } from 'node:util'
import type { NativeChatMessage } from '../../../../src/shared/native-chat/native-chat-types'
import { nativeChatToolFoldKind } from '../../../../src/shared/native-chat/tools/native-chat-tool-fold'
import { IncrementalToolFold } from '../../../../src/shared/native-chat/tools/native-chat-tool-fold-incremental'
import {
  isCriticalNativeChatJournalUpdate,
  isCriticalNativeChatUpdate
} from '../../../../src/shared/native-chat/transcript/streaming/native-chat-critical-update'
import { NativeChatUpdateBatcher } from '../../../../src/shared/native-chat/transcript/streaming/native-chat-update-batcher'
import { legacyFoldToolMessages } from './tool-fold-legacy-baseline'
import {
  buildActiveHead,
  buildHistoryPrefix,
  buildToolCalls,
  criticalFixtures,
  type ToolCallFixture
} from './tool-fold-benchmark-fixture'

export function percentile(samples: readonly number[], rank: number): number {
  if (samples.length === 0) {
    return 0
  }
  const sorted = [...samples].sort((left, right) => left - right)
  return sorted[Math.min(sorted.length - 1, Math.floor(rank * (sorted.length - 1)))] ?? 0
}

type TimingSummary = {
  totalMs: number
  appendP50Ms: number
  appendP95Ms: number
  updateP50Ms: number
  updateP95Ms: number
}

function summarize(total: number, appends: number[], updates: number[]): TimingSummary {
  return {
    totalMs: total,
    appendP50Ms: percentile(appends, 0.5),
    appendP95Ms: percentile(appends, 0.95),
    updateP50Ms: percentile(updates, 0.5),
    updateP95Ms: percentile(updates, 0.95)
  }
}

function runLegacyBaseline(
  prefix: readonly NativeChatMessage[],
  head: NativeChatMessage,
  calls: readonly ToolCallFixture[],
  scope: 'full' | 'last-group'
): TimingSummary {
  const active = scope === 'full' ? [...prefix, head] : [head]
  const appends: number[] = []
  const updates: number[] = []
  const started = performance.now()
  for (const { running, done } of calls) {
    active.push(running)
    let at = performance.now()
    legacyFoldToolMessages(active)
    appends.push(performance.now() - at)
    active[active.length - 1] = done
    at = performance.now()
    legacyFoldToolMessages(active)
    updates.push(performance.now() - at)
  }
  return summarize(performance.now() - started, appends, updates)
}

function runIncremental(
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
  const started = performance.now()
  for (const { running, done } of calls) {
    let at = performance.now()
    folder.append(running, 'tool')
    folder.projection()
    appends.push(performance.now() - at)
    at = performance.now()
    if (!folder.replace(running, done, 'tool')) {
      throw new Error(`Incremental replace failed for ${running.id}`)
    }
    folder.projection()
    updates.push(performance.now() - at)
  }
  return summarize(performance.now() - started, appends, updates)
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
    if (!isDeepStrictEqual(folder.projection().rows, legacyFoldToolMessages(messages))) {
      return { checks, parity: false }
    }
    checks += 1
    messages[messages.length - 1] = done
    if (!folder.replace(running, done, 'tool')) {
      return { checks, parity: false }
    }
    if (!isDeepStrictEqual(folder.projection().rows, legacyFoldToolMessages(messages))) {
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
  const full = runLegacyBaseline(prefix, head, calls, 'full')
  const lastGroup = runLegacyBaseline(prefix, head, calls, 'last-group')
  const incremental = runIncremental(prefix, head, calls)
  const parity = checkFoldParity(prefix, head, calls)
  return {
    toolCalls,
    operations: toolCalls * 2,
    historyPrefixMessages: prefix.length,
    beforeFull: full,
    beforeLastGroup: lastGroup,
    afterIncremental: incremental,
    parity
  }
}

export function checkRapidSessionSwitching() {
  const sessionIds = ['session-a', 'session-b', 'session-c', 'session-d']
  const sessions = sessionIds.map((id) => {
    const head = { ...buildActiveHead(), id: `${id}-head` }
    const calls = buildToolCalls(120).map(({ running, done }) => ({
      running: { ...running, id: `${id}-${running.id}` },
      done: { ...done, id: `${id}-${done.id}` }
    }))
    const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
    const messages = [head]
    folder.append(head)
    return { id, calls, folder, messages, next: 0 }
  })
  type Pending = { sessionId: string; folder: IncrementalToolFold }
  const committed = new Map<string, NativeChatMessage[]>()
  const scheduled: { flush: () => void; active: boolean }[] = []
  let activeSession = sessions[0]!.id
  let crossTalk = 0
  const batcher = new NativeChatUpdateBatcher<Pending>({
    schedule: (flush) => {
      const entry = { flush, active: true }
      scheduled.push(entry)
      return () => {
        entry.active = false
      }
    },
    onFlush: (value, key) => {
      if (key !== activeSession || key !== value.sessionId) {
        crossTalk += 1
      }
      committed.set(key, value.folder.projection().rows)
    }
  })
  let seed = 2463534242
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  let switches = 0
  let consistencyChecks = 0
  const verify = (session: (typeof sessions)[number]): void => {
    consistencyChecks += 1
    const expected = legacyFoldToolMessages(session.messages)
    if (!isDeepStrictEqual(session.folder.projection().rows, expected)) {
      throw new Error(`Session ${session.id} diverged from full fold`)
    }
  }
  for (let step = 0; step < 300; step += 1) {
    const nextSession = sessions[Math.floor(random() * sessions.length)]!
    if (nextSession.id !== activeSession) {
      switches += 1
      batcher.cancel()
      activeSession = nextSession.id
    }
    const call = nextSession.calls[nextSession.next]
    if (call) {
      nextSession.messages.push(call.running)
      nextSession.folder.append(call.running, 'tool')
      nextSession.messages[nextSession.messages.length - 1] = call.done
      nextSession.folder.replace(call.running, call.done, 'tool')
      nextSession.next += 1
      batcher.submit(nextSession.id, { sessionId: nextSession.id, folder: nextSession.folder })
    }
    if (step % 15 === 0) {
      verify(nextSession)
    }
    if (step % 7 === 0) {
      const next = scheduled.find((entry) => entry.active)
      if (next) {
        next.active = false
        next.flush()
      }
      if (committed.has(activeSession) && step % 35 === 0) {
        verify(nextSession)
      }
    }
  }
  batcher.flush()
  for (const session of sessions) {
    verify(session)
  }
  return { switches, consistencyChecks, crossTalk, passed: crossTalk === 0 }
}

export function checkCriticalImmediate() {
  const fixtures = criticalFixtures()
  const flushed: string[] = []
  const scheduled: { flush: () => void; active: boolean }[] = []
  const batcher = new NativeChatUpdateBatcher<{ label: string }>({
    schedule: (flush) => {
      const entry = { flush, active: true }
      scheduled.push(entry)
      return () => {
        entry.active = false
      }
    },
    onFlush: (value) => flushed.push(value.label)
  })
  const results: {
    name: string
    messageCritical: boolean
    journalCritical: boolean
    immediate: boolean
    flushed: string[]
    pendingTimersAfterUrgent: number
  }[] = []
  const previousMessages: NativeChatMessage[] = [
    {
      id: 'baseline',
      role: 'user',
      timestamp: 0,
      source: 'transcript',
      blocks: [{ type: 'text', text: 'start' }]
    }
  ]
  for (const fixture of fixtures) {
    batcher.cancel()
    flushed.length = 0
    batcher.submit('session', { label: `ordinary-${fixture.name}` })
    const messageCritical = isCriticalNativeChatUpdate(previousMessages, [
      ...previousMessages,
      fixture.message
    ])
    const journalCritical = isCriticalNativeChatJournalUpdate([], [fixture.journal])
    const immediate = batcher.submit(
      'session',
      { label: fixture.name },
      messageCritical || journalCritical
    )
    results.push({
      name: fixture.name,
      messageCritical,
      journalCritical,
      immediate,
      flushed: [...flushed],
      pendingTimersAfterUrgent: scheduled.filter((entry) => entry.active).length
    })
  }
  return {
    results,
    flushed,
    passed: results.every(
      (result) =>
        result.messageCritical &&
        result.journalCritical &&
        result.immediate &&
        result.flushed.length === 1 &&
        result.flushed[0] === result.name &&
        result.pendingTimersAfterUrgent === 0
    ),
    pendingFlushesAfterUrgent: scheduled.filter((entry) => entry.active).length
  }
}

import { isDeepStrictEqual } from 'node:util'
import type { NativeChatMessage } from '../../../../src/shared/native-chat/native-chat-types'
import { nativeChatToolFoldKind } from '../../../../src/shared/native-chat/tools/native-chat-tool-fold'
import { IncrementalToolFold } from '../../../../src/shared/native-chat/tools/native-chat-tool-fold-incremental'
import {
  isCriticalNativeChatJournalUpdate,
  isCriticalNativeChatLatestTurnUpdate,
  isCriticalNativeChatUpdate
} from '../../../../src/shared/native-chat/transcript/streaming/native-chat-critical-update'
import { NativeChatUpdateBatcher } from '../../../../src/shared/native-chat/transcript/streaming/native-chat-update-batcher'
import { legacyFoldToolMessages } from './tool-fold-legacy-baseline'
import { buildActiveHead, buildToolCalls, criticalFixtures } from './tool-fold-benchmark-fixture'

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

export function checkLatestTurnImmediate() {
  const base = {
    itemId: 'turn-item',
    observedAt: 1,
    turn: { turnId: 'turn-1', state: 'running' as const }
  }
  const cases = [
    {
      name: 'interrupted',
      next: { ...base, turn: { ...base.turn, state: 'interrupted' as const } }
    },
    {
      name: 'unverifiable',
      next: { ...base, turn: { ...base.turn, state: 'unverifiable' as const } }
    },
    {
      name: 'failure',
      next: {
        ...base,
        turn: { ...base.turn, state: 'completed' as const, outcome: 'failure' as const }
      }
    },
    {
      name: 'cancellation',
      next: {
        ...base,
        turn: { ...base.turn, state: 'completed' as const, outcome: 'cancellation' as const }
      }
    }
  ]
  return {
    results: cases.map((entry) => ({
      name: entry.name,
      critical: isCriticalNativeChatLatestTurnUpdate(base, entry.next)
    })),
    passed: cases.every((entry) => isCriticalNativeChatLatestTurnUpdate(base, entry.next))
  }
}

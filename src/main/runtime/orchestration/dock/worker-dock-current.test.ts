import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../db/orchestration-db'
import {
  acknowledgeClosedBotItemDispatches,
  acknowledgeWorkerDock,
  readUnacknowledgedFailedBotItemUids,
  readWorkerDock
} from './worker-dock-read'
import { refreshWorkerDockActivity } from './worker-dock-activity'
import { subscribeWorkerDock } from './worker-dock-stream'

// The strip's current-work rule: live work always; failures only while recent, unacknowledged,
// not stopped by the owner, not replaced by a retry and not on a completed task; unresolved or
// unverified rows age out.
const session = '22222222-2222-4222-8222-222222222222'
const party = `tavro_session_id:${session}`
const NOW = Date.parse('2026-11-23T12:00:00Z')
const HOUR = 60 * 60_000
let db: OrchestrationDb
beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  db = new OrchestrationDb(':memory:')
})
afterEach(() => {
  db.close()
  vi.useRealTimers()
})

function task() {
  return db.createTask({ runId: 'run_legacy_local', spec: 'Verify journal writes' }).id
}
function dispatch(taskId = task()) {
  const { dispatch: created } = db.createStartingWorkerDispatch({
    creator: { kind: 'system' },
    maxDepth: 10,
    taskId,
    startOptions: { agent: 'codex' }
  })
  db.db
    .prepare('UPDATE dispatch_contexts SET creator_tavro_session_id = ? WHERE id = ?')
    .run(session, created.id)
  return created.id
}
/** Moves a dispatch to a lifecycle state last changed `ago` ms before now. */
function settle(id: string, state: string, ago: number) {
  db.db
    .prepare('UPDATE worker_dispatches SET state = ?, updated_at = ? WHERE dispatch_id = ?')
    .run(state, new Date(NOW - ago).toISOString(), id)
}
const current = () =>
  readWorkerDock(db, { party, direction: 'around', currentOnly: true }).identities.map(
    (row) => row.dispatchId
  )
const settlementOf = (id: string) =>
  String(
    db.db.prepare('SELECT settlement FROM worker_dock_facts WHERE dispatch_id = ?').get(id)
      ?.settlement
  )

it('always shows live work, however old', () => {
  const starting = dispatch()
  const ready = dispatch()
  settle(ready, 'ready', 30 * 24 * HOUR)
  const stopping = dispatch()
  settle(stopping, 'stopping', 30 * 24 * HOUR)
  expect(new Set(current())).toEqual(new Set([starting, ready, stopping]))
})

it('shows a failure from the last four hours and drops an older one', () => {
  const recent = dispatch()
  settle(recent, 'failed', HOUR)
  const old = dispatch()
  settle(old, 'failed', 5 * HOUR)
  const stopped = dispatch()
  settle(stopped, 'stopped', 2 * HOUR)
  const abandoned = dispatch()
  settle(abandoned, 'abandoned', HOUR)
  expect(new Set(current())).toEqual(new Set([recent]))
})

it('drops an acknowledged failure', () => {
  const failed = dispatch()
  settle(failed, 'failed', HOUR)
  expect(current()).toEqual([failed])
  acknowledgeWorkerDock(db, {
    party,
    settlements: [{ dispatchId: failed, settlement: settlementOf(failed) }],
    acknowledged: true
  })
  expect(current()).toEqual([])
})

it('drops a failure a later dispatch of the same task replaced', () => {
  const shared = task()
  const first = dispatch(shared)
  settle(first, 'failed', 2 * HOUR)
  // The coordinator retries the task: it is ready again and gets a new dispatch.
  db.db.prepare("UPDATE tasks SET status = 'ready' WHERE id = ?").run(shared)
  const retry = dispatch(shared)
  const other = dispatch()
  settle(other, 'failed', 2 * HOUR)
  expect(new Set(current())).toEqual(new Set([retry, other]))
})

it('shows at most four failures, newest first', () => {
  const failures = [1, 2, 3, 4, 5, 6].map((minutes) => {
    const id = dispatch()
    settle(id, 'failed', minutes * 60_000)
    return id
  })
  expect(current()).toEqual(failures.slice(0, 4))
})

it('fences an unresolved launch or stop after an hour', () => {
  const launching = dispatch()
  settle(launching, 'start_unknown', 30 * 60_000)
  const stale = dispatch()
  settle(stale, 'start_unknown', 2 * HOUR)
  const stopping = dispatch()
  settle(stopping, 'stop_unknown', 3 * HOUR)
  expect(current()).toEqual([launching])
})

it('drops a ready worker with no fresh status a day after its last change', () => {
  const recent = dispatch()
  settle(recent, 'ready', 2 * HOUR)
  const stale = dispatch()
  settle(stale, 'ready', 25 * HOUR)
  // Before any status read the host cannot tell, so both stay.
  expect(new Set(current())).toEqual(new Set([recent, stale]))
  refreshWorkerDockActivity(db, party, {
    readAgentStatusOfPanes: () => [],
    readObservedAgentStatusPaneIdentityFn: () => ({ kind: 'unobserved' }),
    getAgentStatusTerminalHandleForPaneKey: () => undefined,
    getTerminalProcessIncarnation: () => null
  })
  expect(current()).toEqual([recent])
})

it('re-reads when a shown failure ages out, with no write to wake it', async () => {
  const failed = dispatch()
  settle(failed, 'failed', 4 * HOUR - 5 * 60_000)
  const emit = vi.fn<(snapshot: ReturnType<typeof readWorkerDock>) => void>()
  const unsubscribe = subscribeWorkerDock(db, party, emit, undefined, true, true)
  try {
    expect(emit.mock.lastCall?.[0].identities.map((row) => row.dispatchId)).toEqual([failed])
    await vi.advanceTimersByTimeAsync(6 * 60_000)
    expect(emit.mock.lastCall?.[0].identities).toEqual([])
  } finally {
    unsubscribe()
  }
})

it('drops a failure once its task is completed, and re-reads when it is', async () => {
  const done = task()
  const failed = dispatch(done)
  settle(failed, 'failed', HOUR)
  const emit = vi.fn<(snapshot: ReturnType<typeof readWorkerDock>) => void>()
  const unsubscribe = subscribeWorkerDock(db, party, emit, undefined, true, true)
  try {
    expect(emit.mock.lastCall?.[0].identities.map((row) => row.dispatchId)).toEqual([failed])
    // The work finished another way, e.g. `task-update --status completed`.
    db.updateTaskStatus(done, 'completed', 'finished by a follow-up')
    await vi.advanceTimersByTimeAsync(0)
    expect(emit.mock.lastCall?.[0].identities).toEqual([])
    expect(current()).toEqual([])
  } finally {
    unsubscribe()
  }
})

it('re-reads when a task completes whose failed dispatch was already settled', async () => {
  const done = task()
  const failed = dispatch(done)
  settle(failed, 'failed', HOUR)
  db.db.prepare("UPDATE dispatch_contexts SET status = 'failed' WHERE id = ?").run(failed)
  const emit = vi.fn<(snapshot: ReturnType<typeof readWorkerDock>) => void>()
  const unsubscribe = subscribeWorkerDock(db, party, emit, undefined, true, true)
  try {
    expect(emit.mock.lastCall?.[0].identities.map((row) => row.dispatchId)).toEqual([failed])
    db.updateTaskStatus(done, 'completed', 'finished by a new task')
    await vi.advanceTimersByTimeAsync(0)
    expect(emit.mock.lastCall?.[0].identities).toEqual([])
  } finally {
    unsubscribe()
  }
})

it('keeps unresolved failures counted accurately when none are superseded', () => {
  const failA = dispatch()
  settle(failA, 'failed', HOUR)
  const failB = dispatch()
  settle(failB, 'failed', 30 * 60_000)
  expect(new Set(current())).toEqual(new Set([failA, failB]))
})

it('drops a failure that was handed over to a replacement worker that succeeded', () => {
  const failed = dispatch()
  settle(failed, 'failed', HOUR)
  expect(current()).toEqual([failed])
  const replacement = dispatch()
  settle(replacement, 'succeeded', 30 * 60_000)
  db.recordWorkerHandover(failed, {
    reason: 'quota-paused',
    handedOverTo: {
      dispatchId: replacement,
      agent: 'codex',
      model: 'gpt-5.4',
      effort: 'medium',
      providerId: null,
      terminalId: null,
      title: 'Replacement'
    },
    at: NOW
  })
  expect(current()).toEqual([])
})

it('drops a failure replaced by a retry or follow-up on a new task', () => {
  const retried = dispatch()
  settle(retried, 'failed', HOUR)
  const retryDispatch = dispatch()
  db.db
    .prepare('UPDATE dispatch_contexts SET retry_of_dispatch_id = ? WHERE id = ?')
    .run(retried, retryDispatch)
  settle(retryDispatch, 'succeeded', 30 * 60_000)

  const followed = dispatch()
  settle(followed, 'failed', HOUR)
  const followDispatch = dispatch()
  db.db
    .prepare('UPDATE dispatch_contexts SET follow_up_of_dispatch_id = ? WHERE id = ?')
    .run(followed, followDispatch)
  settle(followDispatch, 'succeeded', 30 * 60_000)

  expect(current()).toEqual([])
})

it('keeps an unresolved failure when another independent parallel task on the same open bot-item succeeds', () => {
  const parallelFailed = dispatch()
  db.db
    .prepare("UPDATE dispatch_contexts SET origin_ref = 'bot-item:item-parallel' WHERE id = ?")
    .run(parallelFailed)
  settle(parallelFailed, 'failed', HOUR)

  const parallelSucceeded = dispatch()
  db.db
    .prepare("UPDATE dispatch_contexts SET origin_ref = 'bot-item:item-parallel' WHERE id = ?")
    .run(parallelSucceeded)
  settle(parallelSucceeded, 'succeeded', 30 * 60_000)

  expect(current()).toEqual([parallelFailed])
})

it('keeps only unresolved failures in mixed scenarios and drops closed bot-item failures', () => {
  const unresolvedA = dispatch()
  settle(unresolvedA, 'failed', HOUR)
  const unresolvedB = dispatch()
  settle(unresolvedB, 'failed', 30 * 60_000)

  const closedItemFailed = dispatch()
  db.db
    .prepare("UPDATE dispatch_contexts SET origin_ref = 'bot-item:item-closed' WHERE id = ?")
    .run(closedItemFailed)
  settle(closedItemFailed, 'failed', 45 * 60_000)

  const handedOver = dispatch()
  settle(handedOver, 'failed', 50 * 60_000)
  const takeover = dispatch()
  settle(takeover, 'succeeded', 20 * 60_000)
  db.recordWorkerHandover(handedOver, {
    reason: 'failed',
    handedOverTo: {
      dispatchId: takeover,
      agent: 'codex',
      model: 'gpt-5.4',
      effort: 'medium',
      providerId: null,
      terminalId: null,
      title: 'Takeover'
    },
    at: NOW
  })

  expect(readUnacknowledgedFailedBotItemUids(db)).toEqual(['item-closed'])
  expect(new Set(current())).toEqual(new Set([unresolvedA, unresolvedB, closedItemFailed]))

  expect(acknowledgeClosedBotItemDispatches(db, ['item-closed'])).toBe(1)
  expect(readUnacknowledgedFailedBotItemUids(db)).toEqual([])
  expect(new Set(current())).toEqual(new Set([unresolvedA, unresolvedB]))
})

import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import {
  formatWorkerAutoCloseCountdown,
  WORKER_AUTO_CLOSE_GRACE_MS
} from '../../../../../shared/orchestration/workers/worker-auto-close'
import '../contract-constants'
import '../messages/mailbox-routing-page'
import '../dispatch-row-writer'
import '../attempt-outcome-projection'

describe('worker terminal auto-release', () => {
  let db: OrchestrationDb | undefined

  afterEach(() => {
    db?.close()
    db = undefined
  })

  function seatFinishedWorker(nowMs: number): OrchestrationDb {
    db = new OrchestrationDb(':memory:')
    db.db
      .prepare(
        "INSERT INTO worker_dispatches (dispatch_id, state, agent_terminal_handle) VALUES ('dispatch_1', 'succeeded', 'handle_1')"
      )
      .run()
    db.db
      .prepare(
        `INSERT INTO worker_terminal_resources
          (id, origin_dispatch_id, owner_dispatch_id, terminal_handle, pane_key, ownership_state, release_state)
        VALUES ('resource_1', 'dispatch_1', 'dispatch_1', 'handle_1', 'pane_1', 'owned', 'not_requested')`
      )
      .run()
    db.armWorkerTerminalAutoReleaseStatement('dispatch_1', nowMs)
    return db
  }

  it('closes a finished worker after the two-minute grace window', () => {
    expect(WORKER_AUTO_CLOSE_GRACE_MS).toBe(120_000)
    const nowMs = Date.UTC(2026, 0, 1, 12, 0, 0)
    const database = seatFinishedWorker(nowMs)
    const deadline = database.nextWorkerTerminalAutoReleaseAtMs()
    expect(deadline).toBe(nowMs + WORKER_AUTO_CLOSE_GRACE_MS)
    expect(formatWorkerAutoCloseCountdown(new Date(deadline!).toISOString(), nowMs)).toBe('2:00')
    expect(formatWorkerAutoCloseCountdown(new Date(deadline!).toISOString(), nowMs + 2_000)).toBe(
      '1:58'
    )

    expect(
      database.claimDueWorkerTerminalAutoReleases(nowMs + WORKER_AUTO_CLOSE_GRACE_MS - 1)
    ).toBe(0)
    expect(database.claimDueWorkerTerminalAutoReleases(nowMs + WORKER_AUTO_CLOSE_GRACE_MS)).toBe(1)
    expect(database.getWorkerTerminalResource('resource_1')).toMatchObject({
      release_state: 'requested'
    })
  })

  it('suspends the deadline while the agent works again and restarts it on rest', () => {
    const nowMs = Date.UTC(2026, 0, 1, 12, 0, 0)
    const database = seatFinishedWorker(nowMs)
    expect(
      database.claimDueWorkerTerminalAutoReleases(nowMs + WORKER_AUTO_CLOSE_GRACE_MS, () => true)
    ).toBe(0)
    expect(database.getWorkerTerminalResource('resource_1')?.auto_release_at).toBeNull()

    const restartedAt = nowMs + 60_000
    database.restartWorkerTerminalAutoRelease('pane_1', restartedAt)
    expect(database.nextWorkerTerminalAutoReleaseAtMs()).toBe(
      restartedAt + WORKER_AUTO_CLOSE_GRACE_MS
    )
  })
})

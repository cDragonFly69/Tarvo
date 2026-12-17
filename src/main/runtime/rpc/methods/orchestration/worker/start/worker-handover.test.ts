import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createWorkerReleaseFixture,
  coordinatorPaneKey,
  isStartReceipt,
  type WorkerReleaseFixture
} from '../release/worker-release.test-fixture'
import { parseWorkerHandover } from '../../../../../../../shared/workers/worker-handover'
import { handoverReasonOf } from '../../../../../orchestration/db/worker-dispatch/worker-handover'
import { setStructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { applyWorkerHandover, resolveWorkerHandoverSource } from './worker-handover'
import {
  cancelHandoverUsageLimitAutoContinue,
  type WorkerHandoverHost
} from './worker-handover-cleanup'

function createHandoverFixture() {
  const base: WorkerReleaseFixture = createWorkerReleaseFixture()
  const { db, runtime, activeRunId, call } = base
  let seq = 0
  const handleFor = (handle: string): string | null => {
    const match = /^term_worker_(\d+)$/.exec(handle)
    return match
      ? `tab_worker_${match[1]}:bbbbbbbb-bbbb-4bbb-8bbb-${match[1].padStart(12, '0')}`
      : null
  }
  vi.spyOn(runtime, 'createTerminal').mockImplementation(async (_target, options) => {
    seq += 1
    return {
      handle: `term_worker_${seq}`,
      worktreeId: 'repo::worktree',
      title: options?.title ?? 'worker'
    }
  })
  vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) => {
    if (handle === 'term_coord') {
      return coordinatorPaneKey
    }
    return handleFor(handle)
  })
  vi.spyOn(runtime, 'getTerminalProcessIncarnation').mockImplementation((handle) => {
    const match = /^term_worker_(\d+)$/.exec(handle)
    return match ? `pty-worker-${match[1]}:11111111-1111-4111-8111-111111111111` : null
  })
  vi.spyOn(runtime, 'getOrchestrationDispatchAuthority').mockImplementation((handle) => {
    const paneKey = handle === 'term_coord' ? coordinatorPaneKey : handleFor(handle)
    const processIncarnation =
      handle === 'term_coord' ? null : runtime.getTerminalProcessIncarnation(handle)
    if (!paneKey || !processIncarnation || handle === 'term_coord') {
      return null
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: worker start reads only these authority fields.
    return {
      terminalHandle: handle,
      paneKey,
      processIncarnation,
      hostScope: { kind: 'local', hostId: 'local' }
    } as never
  })
  vi.spyOn(runtime, 'showTerminal').mockImplementation(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: release reads only the handle, worktree and status of a shown terminal.
    async (handle) => ({ handle, worktreeId: 'repo::worktree', status: 'running' }) as never
  )
  vi.spyOn(runtime, 'waitForTerminal').mockImplementation(async (handle) => ({
    handle,
    condition: 'tui-idle' as const,
    satisfied: true,
    status: 'running',
    exitCode: null
  }))
  vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockImplementation(async (handle) => ({
    handle,
    accepted: true,
    bytesWritten: 1
  }))
  vi.spyOn(runtime, 'readTerminal').mockImplementation(async (handle) => ({
    handle,
    status: 'running',
    tail: ['worker output'],
    truncated: false,
    nextCursor: '1'
  }))
  vi.spyOn(runtime, 'closeTerminal').mockImplementation(async (handle) => ({
    handle,
    tabId: 'tab-worker',
    ptyKilled: true
  }))
  vi.spyOn(runtime, 'isTerminalRunningAgent').mockResolvedValue(true)
  vi.spyOn(runtime, 'getExactWorkerProviderSession').mockReturnValue(null)

  async function callStart(params: Record<string, unknown>) {
    return call('orchestration.workerStart', params)
  }

  async function startTaskWorker(
    spec: string,
    overrides: Record<string, unknown> = {}
  ): Promise<{ taskId: string; dispatchId: string; terminalHandle: string }> {
    const task = db.createTask({ spec, runId: activeRunId })
    const result = await callStart({
      task: task.id,
      from: 'term_coord',
      agent: 'codex',
      ...overrides
    })
    if (!isStartReceipt(result)) {
      throw new Error('expected worker start receipt')
    }
    expect(result.state).toBe('ready')
    return {
      taskId: task.id,
      dispatchId: result.dispatchId,
      terminalHandle: `term_worker_${seq}`
    }
  }

  return { ...base, callStart, startTaskWorker }
}

describe('worker-start handover', () => {
  const dbs: ReturnType<typeof createHandoverFixture>['db'][] = []
  afterEach(() => {
    for (const db of dbs.splice(0)) {
      db.close()
    }
    setStructuredAgentSessionHost(null)
    vi.restoreAllMocks()
  })

  it('records handedOverTo, stops the superseded live worker and closes its terminal', async () => {
    const fixture = createHandoverFixture()
    dbs.push(fixture.db)
    const { db, runtime, call } = fixture
    const old = await fixture.startTaskWorker('Old task', {
      model: 'gpt-5.2-codex',
      effort: 'high'
    })
    db.db
      .prepare('UPDATE dispatch_contexts SET assignee_tavro_session_id = ? WHERE id = ?')
      .run('chat-old', old.dispatchId)
    const cancelContinue = vi.fn(async () => {})
    setStructuredAgentSessionHost({
      deps: { store: null },
      journalReads: async () => ({
        usageLimitCut: async () => ({ turnItemId: 'turn-old', resetsAt: 1_900_000_000_000 })
      }),
      usageLimitContinue: { cancel: cancelContinue }
    } as unknown as Parameters<typeof setStructuredAgentSessionHost>[0])
    vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue(undefined)
    const dockChanged = vi.spyOn(db.workerDockSources, 'changedDispatch')
    const replacement = await fixture.startTaskWorker('Replacement task', {
      agent: 'claude',
      supersede: old.dispatchId
    })

    const stored = parseWorkerHandover(db.getWorkerDispatch(old.dispatchId)?.handover_json ?? null)
    expect(stored).not.toBeNull()
    expect(stored).toMatchObject({
      handedOverTo: {
        dispatchId: replacement.dispatchId,
        terminalId: replacement.terminalHandle,
        title: 'Replacement task',
        agent: 'claude'
      },
      reason: 'superseded'
    })
    expect(stored?.handedOverTo.sessionId).toBeUndefined()
    const oldWorker = db.getWorkerDispatch(old.dispatchId)
    expect(oldWorker?.state).toBe('stopped')
    expect(oldWorker?.handover_json).toBe(JSON.stringify(stored))
    expect(vi.mocked(runtime.closeTerminal)).toHaveBeenCalledWith(old.terminalHandle)
    expect(dockChanged).toHaveBeenCalledWith(old.dispatchId)
    expect(cancelContinue).toHaveBeenCalledWith({
      sessionId: 'chat-old',
      turnItemId: 'turn-old',
      resetsAt: 1_900_000_000_000,
      cancelled: true
    })

    const shown: unknown = await call('orchestration.workerShow', { dispatch: old.dispatchId })
    expect(shown).toMatchObject({
      handedOverTo: { dispatchId: replacement.dispatchId },
      handover: {
        handedOverTo: { dispatchId: replacement.dispatchId },
        reason: 'superseded'
      }
    })
    const oldTerminal = db.getWorkerTerminalResourceByOwner(old.dispatchId)
    expect(oldTerminal?.release_state).toBe('released')
  })

  it('hands over automatically on retry of a quota-failed worker and finds an item candidate', async () => {
    const fixture = createHandoverFixture()
    dbs.push(fixture.db)
    const { db, activeRunId, call } = fixture
    const old = await fixture.startTaskWorker('Quota task', { origin: undefined })
    db.settleWorkerReport({
      taskId: old.taskId,
      dispatchId: old.dispatchId,
      outcome: 'failed',
      result: 'Claude AI usage limit reached|1900000000'
    })
    expect(db.getWorkerDispatch(old.dispatchId)?.state).toBe('failed')

    const retried = await fixture.callStart({
      task: old.taskId,
      from: 'term_coord',
      agent: 'claude',
      retryOf: old.dispatchId
    })
    expect(retried).toMatchObject({ state: 'ready' })
    const stored = parseWorkerHandover(db.getWorkerDispatch(old.dispatchId)?.handover_json ?? null)
    expect(stored).toMatchObject({
      handedOverTo: { dispatchId: isStartReceipt(retried) ? retried.dispatchId : '' },
      reason: 'quota-paused'
    })

    // The same-item candidate path: a stopped worker with no handover is found for a new start.
    const task = db.createTask({ spec: 'Item worker', runId: activeRunId })
    const { dispatch: itemDispatch } = db.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 10,
      taskId: task.id,
      startOptions: {},
      originRef: 'bot-item:uid-auto'
    })
    db.failWorkerStart(itemDispatch.id, 'turn', 'insufficient_quota')
    expect(resolveWorkerHandoverSource(db, { origin: 'bot-item:uid-auto' })).toEqual({
      dispatchId: itemDispatch.id,
      explicit: false
    })
    expect(
      resolveWorkerHandoverSource(db, {
        origin: 'bot-item:uid-auto',
        retryOf: old.dispatchId
      })
    ).toEqual({ dispatchId: old.dispatchId, explicit: false })

    const replacement = await fixture.startTaskWorker('Auto replacement')
    const handover = await applyWorkerHandover({
      runtime: fixture.runtime,
      db,
      oldDispatchId: itemDispatch.id,
      newDispatchId: replacement.dispatchId,
      explicit: false,
      params: {},
      mutation: undefined
    })
    expect(handover).toMatchObject({
      handedOverTo: { dispatchId: replacement.dispatchId },
      reason: 'quota-paused'
    })
    const shown: unknown = await call('orchestration.workerShow', {
      dispatch: itemDispatch.id
    })
    expect(shown).toMatchObject({ handover: { reason: 'quota-paused' } })
  })

  it('ignores a succeeded worker whose result text mentions quota', async () => {
    const fixture = createHandoverFixture()
    dbs.push(fixture.db)
    const { db, activeRunId } = fixture
    const failedTask = db.createTask({ spec: 'Quota failed', runId: activeRunId })
    const { dispatch: failed } = db.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 10,
      taskId: failedTask.id,
      startOptions: {},
      originRef: 'bot-item:uid-succeeded-skip'
    })
    db.failWorkerStart(failed.id, 'turn', 'insufficient_quota')
    const succeededTask = db.createTask({ spec: 'Succeeded task', runId: activeRunId })
    const { dispatch: succeeded } = db.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 10,
      taskId: succeededTask.id,
      startOptions: {},
      originRef: 'bot-item:uid-succeeded-skip'
    })
    db.markWorkerDispatchReady(succeeded.id)
    expect(
      db.settleWorkerReport({
        taskId: succeededTask.id,
        dispatchId: succeeded.id,
        outcome: 'succeeded',
        result: 'Checked usage limit behavior and quota fallback wording'
      }).action
    ).toBe('settled')
    expect(db.getWorkerDispatch(succeeded.id)?.state).toBe('succeeded')
    expect(db.findItemHandoverCandidate('bot-item:uid-succeeded-skip')).toMatchObject({
      dispatchId: failed.id,
      workerState: 'failed'
    })
    // With only a succeeded worker, there is no handover candidate at all.
    const onlyTask = db.createTask({ spec: 'Only succeeded', runId: activeRunId })
    const { dispatch: onlySucceeded } = db.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 10,
      taskId: onlyTask.id,
      startOptions: {},
      originRef: 'bot-item:uid-only-succeeded'
    })
    db.markWorkerDispatchReady(onlySucceeded.id)
    db.settleWorkerReport({
      taskId: onlyTask.id,
      dispatchId: onlySucceeded.id,
      outcome: 'succeeded',
      result: 'Quota reset completed successfully'
    })
    expect(db.findItemHandoverCandidate('bot-item:uid-only-succeeded')).toBeNull()
  })

  it('rejects conflicting supersede flags and unknown old dispatches', () => {
    const fixture = createHandoverFixture()
    dbs.push(fixture.db)
    expect(() =>
      resolveWorkerHandoverSource(fixture.db, {
        supersede: 'ctx_a',
        handoverFrom: 'ctx_b'
      })
    ).toThrow(/same Dispatch/)
    expect(() => resolveWorkerHandoverSource(fixture.db, { supersede: 'ctx_missing' })).toThrow(
      /was not found/
    )
  })
})

describe('handover reason classification', () => {
  it('calls quota-shaped failures quota-paused and other failures failed', () => {
    expect(
      handoverReasonOf(
        {
          workerState: 'failed',
          dispatchStatus: 'failed',
          lastFailure: 'insufficient_quota',
          lastError: null,
          result: null
        },
        true
      )
    ).toBe('quota-paused')
    expect(
      handoverReasonOf(
        {
          workerState: 'failed',
          dispatchStatus: 'failed',
          lastFailure: 'tests failed',
          lastError: null,
          result: null
        },
        true
      )
    ).toBe('failed')
    expect(
      handoverReasonOf(
        {
          workerState: 'ready',
          dispatchStatus: 'dispatched',
          lastFailure: null,
          lastError: null,
          result: null
        },
        true
      )
    ).toBe('superseded')
  })
})

describe('cancelHandoverUsageLimitAutoContinue', () => {
  it('cancels the usage-limit cut for the old worker session', async () => {
    const cancel = vi.fn(async () => {})
    const host: WorkerHandoverHost = {
      journalReads: vi.fn(async () => ({
        usageLimitCut: async () => ({ turnItemId: 'turn-1', resetsAt: 1_900_000_000_000 })
      })),
      usageLimitContinue: { cancel }
    }
    await expect(cancelHandoverUsageLimitAutoContinue(host, 'chat-old')).resolves.toBe(true)
    expect(cancel).toHaveBeenCalledWith({
      sessionId: 'chat-old',
      turnItemId: 'turn-1',
      resetsAt: 1_900_000_000_000,
      cancelled: true
    })
  })

  it('does nothing without a cut, session or host', async () => {
    const cancel = vi.fn(async () => {})
    const host: WorkerHandoverHost = {
      journalReads: async () => ({ usageLimitCut: async () => null }),
      usageLimitContinue: { cancel }
    }
    await expect(cancelHandoverUsageLimitAutoContinue(host, 'chat-old')).resolves.toBe(false)
    await expect(cancelHandoverUsageLimitAutoContinue(host, null)).resolves.toBe(false)
    await expect(cancelHandoverUsageLimitAutoContinue(null, 'chat-old')).resolves.toBe(false)
    expect(cancel).not.toHaveBeenCalled()
  })
})

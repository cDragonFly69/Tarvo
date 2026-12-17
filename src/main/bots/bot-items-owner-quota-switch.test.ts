import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createWorkerReleaseFixture,
  coordinatorPaneKey,
  isStartReceipt,
  type WorkerReleaseFixture
} from '../runtime/rpc/methods/orchestration/worker/release/worker-release.test-fixture'
import { BOT_ITEM_OWNER_QUOTA_SWITCH_METHOD } from '../runtime/rpc/methods/bots-items-owner-quota-switch'
import type { RpcContext } from '../runtime/rpc/core'
import { parseWorkerHandover } from '../../shared/workers/worker-handover'
import type { BotItemsRemote } from './bot-items-ops'
import type { BotItemBotActor } from './bot-items-input'
import { BotItemsStore } from './bot-items-store'
import { buildQuotaSwitchStartParams } from './bot-worker-quota-switch'

const BOT: BotItemBotActor = { kind: 'bot', botId: 'bot', chatId: 'home' }
const stores: BotItemsStore[] = []

afterEach(() => {
  stores.splice(0).forEach((store) => store.dispose())
  vi.restoreAllMocks()
})

function remoteOf(store: BotItemsStore): BotItemsRemote {
  return {
    get: async (uid: string) => store.get(uid) ?? null,
    byNumber: async (number: number) => store.byNumber(number) ?? null,
    links: async (uid: string) => store.links(uid),
    linkStartedWorker: async (
      uid: string,
      dispatchId: string,
      starter: Parameters<BotItemsStore['linkStartedWorker']>[2],
      now?: number
    ) => store.linkStartedWorker(uid, dispatchId, starter, now),
    ownerStatus: async (
      input: Parameters<BotItemsStore['ownerStatus']>[0],
      actor: Parameters<BotItemsStore['ownerStatus']>[1],
      now?: number
    ) => store.ownerStatus(input, actor, now),
    usageLimitWait: async (uid: string, text: string | null, now?: number) =>
      store.usageLimitWait(uid, text, now)
  } as unknown as BotItemsRemote
}

function createQuotaSwitchFixture() {
  const base: WorkerReleaseFixture = createWorkerReleaseFixture()
  const { db, runtime } = base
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
  vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) =>
    handle === 'term_coord' ? coordinatorPaneKey : handleFor(handle)
  )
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
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue(undefined)

  const store = BotItemsStore.open(':memory:')
  stores.push(store)
  const remote = remoteOf(store)
  const changed = vi.fn()
  Object.assign(runtime, {
    bots: { assertEnabled: () => {}, list: () => [] },
    botItems: {
      store: () => remote,
      changed,
      workersWritten: () => {},
      sendOwedMail: async () => {}
    }
  })
  const context = {
    runtime,
    orchestrationMutation: undefined,
    orchestrationCaller: undefined
  } as unknown as RpcContext

  async function startOldWorker(): Promise<{
    taskId: string
    dispatchId: string
    terminalHandle: string
  }> {
    const task = db.createTask({ spec: 'Fix billing retry', runId: base.activeRunId })
    const result: unknown = await base.call('orchestration.workerStart', {
      task: task.id,
      from: 'term_coord',
      agent: 'codex',
      model: 'gpt-5.2-codex',
      effort: 'high'
    })
    if (!isStartReceipt(result)) {
      throw new Error('expected worker start receipt')
    }
    expect(result.state).toBe('ready')
    return { taskId: task.id, dispatchId: result.dispatchId, terminalHandle: `term_worker_${seq}` }
  }

  return { ...base, context, store, remote, changed, startOldWorker }
}

describe('bots.items.owner.quotaSwitch handover', () => {
  it('starts the replacement, records the handover, links the item and converges the old worker', async () => {
    const fixture = createQuotaSwitchFixture()
    const { db, runtime, store, context, changed } = fixture
    const old = await fixture.startOldWorker()
    db.settleWorkerReport({
      taskId: old.taskId,
      dispatchId: old.dispatchId,
      outcome: 'failed',
      result: 'Claude AI usage limit reached|1900000000'
    })
    expect(db.getWorkerDispatch(old.dispatchId)?.state).toBe('failed')
    const { uid } = store.add(
      {
        ownerBotId: BOT.botId,
        chatId: BOT.chatId,
        source: { kind: 'home', title: null },
        title: 'Ship billing fix',
        status: 'working',
        links: []
      },
      BOT
    )
    store.usageLimitWait(uid, 'Codex usage resets Dec 15, 12:00 PM')
    expect(store.get(uid)?.status).toBe('waiting')

    const result = (await BOT_ITEM_OWNER_QUOTA_SWITCH_METHOD.handler(
      {
        botId: BOT.botId,
        item: uid,
        dispatchId: old.dispatchId,
        requestId: 'handover-1',
        action: 'handover',
        choice: { agent: 'claude', model: 'claude-sonnet-4-5', effort: 'high' }
      },
      context
    )) as {
      dispatchId: string
      previousDispatchId: string
      handover: unknown
    }
    expect(result.previousDispatchId).toBe(old.dispatchId)
    expect(result.dispatchId).not.toBe(old.dispatchId)
    const replacement = db.getWorkerDispatch(result.dispatchId)
    expect(replacement?.state).toBe('ready')
    const stored = parseWorkerHandover(db.getWorkerDispatch(old.dispatchId)?.handover_json ?? null)
    expect(stored).toMatchObject({
      handedOverTo: {
        dispatchId: result.dispatchId,
        title: 'Fix billing retry',
        agent: 'claude',
        model: 'claude-sonnet-4-5',
        effort: 'high'
      },
      reason: 'quota-paused'
    })
    expect(db.getWorkerDispatch(old.dispatchId)?.state).toBe('failed')
    expect(vi.mocked(runtime.closeTerminal)).toHaveBeenCalledWith(old.terminalHandle)
    expect(db.getWorkerTerminalResourceByOwner(old.dispatchId)?.release_state).toBe('released')
    expect(store.links(uid).some((link) => link.ref === result.dispatchId)).toBe(true)
    expect(store.get(uid)?.status).toBe('working')
    expect(changed).toHaveBeenCalled()

    // A repeated request replays the recorded handover instead of starting a third worker.
    const replay = (await BOT_ITEM_OWNER_QUOTA_SWITCH_METHOD.handler(
      {
        botId: BOT.botId,
        item: uid,
        dispatchId: old.dispatchId,
        requestId: 'handover-2',
        action: 'handover',
        choice: { agent: 'claude', model: 'claude-sonnet-4-5', effort: 'high' }
      },
      context
    )) as { dispatchId: string; alreadyHandedOver: boolean }
    expect(replay).toMatchObject({ dispatchId: result.dispatchId, alreadyHandedOver: true })
  })

  it('stops the paused worker and cancels the item through the stop action', async () => {
    const fixture = createQuotaSwitchFixture()
    const { db, store, context } = fixture
    const old = await fixture.startOldWorker()
    const { uid } = store.add(
      {
        ownerBotId: BOT.botId,
        chatId: BOT.chatId,
        source: { kind: 'home', title: null },
        title: 'Stop this item',
        status: 'working',
        links: [{ kind: 'dispatch', ref: old.dispatchId }]
      },
      BOT
    )
    store.usageLimitWait(uid, 'Codex usage resets Dec 15, 12:00 PM')
    const result = (await BOT_ITEM_OWNER_QUOTA_SWITCH_METHOD.handler(
      {
        botId: BOT.botId,
        item: uid,
        dispatchId: old.dispatchId,
        requestId: 'stop-1',
        action: 'stop'
      },
      context
    )) as { action: string; state: string }
    expect(result).toMatchObject({ action: 'stop', state: 'stopped' })
    expect(db.getWorkerDispatch(old.dispatchId)?.state).toBe('stopped')
    expect(store.get(uid)?.status).toBe('canceled')
  })
})

describe('buildQuotaSwitchStartParams', () => {
  it('preserves workspace, task, supersede and a custom CC Switch provider/account/model', () => {
    const providerId = `ccs-${'a'.repeat(64)}`
    const params = buildQuotaSwitchStartParams({
      from: 'term_coord',
      taskId: 'task_1',
      dispatchId: 'ctx_old',
      worktreeId: 'wt_1',
      choice: {
        agent: 'codex',
        providerId,
        model: 'custom-model',
        effort: 'high'
      }
    })
    expect(params).toMatchObject({
      from: 'term_coord',
      task: 'task_1',
      retryOf: 'ctx_old',
      supersede: 'ctx_old',
      worktree: 'id:wt_1',
      agent: 'codex',
      providerId,
      model: 'custom-model',
      effort: 'high'
    })
    const accountParams = buildQuotaSwitchStartParams({
      from: 'term_coord',
      taskId: 'task_1',
      dispatchId: 'ctx_old',
      worktreeId: 'wt_1',
      choice: {
        agent: 'codex',
        providerId: 'account:work',
        accountId: 'work',
        model: 'gpt-5.5',
        effort: 'high'
      }
    })
    expect(accountParams).toMatchObject({
      providerId: 'account:work',
      accountId: 'work',
      model: 'gpt-5.5',
      effort: 'high'
    })
  })

  it('rejects a mismatched account or default effort before any worker starts', () => {
    expect(() =>
      buildQuotaSwitchStartParams({
        from: 'term_coord',
        taskId: 'task_1',
        dispatchId: 'ctx_old',
        worktreeId: 'wt_1',
        choice: {
          agent: 'codex',
          providerId: 'account:work',
          accountId: 'other',
          model: 'gpt-5.5'
        }
      })
    ).toThrow()
    expect(() =>
      buildQuotaSwitchStartParams({
        from: 'term_coord',
        taskId: 'task_1',
        dispatchId: 'ctx_old',
        worktreeId: 'wt_1',
        choice: { agent: 'codex', model: 'gpt-5.5', effort: 'default' }
      })
    ).toThrow()
  })
})

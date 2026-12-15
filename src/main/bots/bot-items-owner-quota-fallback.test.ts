import { afterEach, expect, it } from 'vitest'
import type { RpcContext } from '../runtime/rpc/core'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrchestrationWorkerServer } from '../runtime/orchestration/federation/environment-transport'
import { openRemoteRunLink } from '../runtime/orchestration/db/remote-owned/remote-run-links'
import {
  recordRemoteStart,
  reserveRemotePlacement
} from '../runtime/orchestration/db/remote-owned/remote-placements'
import { BOT_ITEM_OWNER_QUOTA_FALLBACK_METHOD } from '../runtime/rpc/methods/bots-items-owner-quota-fallback'
import type { BotItemBotActor, BotItemOwnerActor } from './bot-items-input'
import { BotItemsStore } from './bot-items-store'

const BOT: BotItemBotActor = { kind: 'bot', botId: 'bot', chatId: 'home' }
const OWNER: BotItemOwnerActor = { kind: 'owner' }
const stores: BotItemsStore[] = []
afterEach(() => stores.splice(0).forEach((store) => store.dispose()))

it('replays a quota fallback status write once for the same requestId', () => {
  const store = BotItemsStore.open(':memory:')
  stores.push(store)
  const { uid } = store.add(
    {
      ownerBotId: BOT.botId,
      chatId: BOT.chatId,
      source: { kind: 'home', title: null },
      title: 'Ship it',
      status: 'working',
      links: []
    },
    BOT
  )
  store.usageLimitWait(uid, 'Codex usage resets Dec 15, 12:00 PM')
  expect(store.get(uid)!.status).toBe('waiting')
  const input = {
    uids: [uid],
    to: 'working' as const,
    comment: 'Quota fallback for worker "Ship it".',
    requestId: 'retry-1'
  }
  store.ownerStatus(input, OWNER)
  const second = store.ownerStatus(input, OWNER)
  expect(second.items[0]?.woke).toBe(false)
  const item = store.get(uid)!
  expect(item.status).toBe('working')
  expect(store.events(uid, 0, 100).filter((event) => event.kind === 'commented')).toHaveLength(1)
  expect(
    store
      .events(uid, 0, 100)
      .filter((event) => event.kind === 'status' && event.actor.kind === 'owner')
  ).toHaveLength(1)
  store.ownerStatus({ ...input, requestId: 'retry-2' }, OWNER)
  expect(store.events(uid, 0, 100).filter((event) => event.kind === 'commented')).toHaveLength(2)
})

const SERVER: OrchestrationWorkerServer = {
  environmentId: 'env_remote',
  name: 'build-mac',
  peerFingerprint: 'fp_server',
  homePeerFingerprint: 'fp_home',
  pairingRevision: 1
}

function fallbackContext(db: OrchestrationDb, store: BotItemsStore): RpcContext {
  return {
    runtime: {
      getOrchestrationDb: () => db,
      bots: { assertEnabled: () => {} },
      botItems: {
        store: () => store,
        changed: () => {},
        sendOwedMail: async () => {}
      }
    }
  } as unknown as RpcContext
}

function savedComment(store: BotItemsStore, uid: string): string {
  const event = store.events(uid, 0, 100).findLast((candidate) => candidate.kind === 'commented')
  return String(event?.data.text ?? '')
}

it('keeps --on in the wake command for a legacy federated dispatch', async () => {
  const db = new OrchestrationDb(':memory:')
  const store = BotItemsStore.open(':memory:')
  stores.push(store)
  try {
    const run = db.createRun({
      objective: 'Remote work run',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: null
    })
    const task = db.createTask({ runId: run.id, spec: 'Remote work' })
    const { dispatch } = db.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 10,
      taskId: task.id,
      startOptions: { on: 'env_remote', serverName: 'build-mac', worktree: 'id:wt_remote' },
      federation: {
        environmentId: 'env_remote',
        environmentName: 'build-mac',
        peerFingerprint: 'fp_server',
        protocolVersion: 1
      }
    })
    db.recordWorkerStage({
      dispatchId: dispatch.id,
      stage: 'remote_input_accepted',
      worktreeId: 'wt_remote'
    })
    const { uid } = store.add(
      {
        ownerBotId: BOT.botId,
        chatId: BOT.chatId,
        source: { kind: 'home', title: null },
        title: 'Ship it',
        status: 'working',
        links: []
      },
      BOT
    )
    store.usageLimitWait(uid, 'Codex usage resets Dec 15, 12:00 PM')
    await BOT_ITEM_OWNER_QUOTA_FALLBACK_METHOD.handler(
      {
        botId: BOT.botId,
        item: uid,
        dispatchId: dispatch.id,
        requestId: 'remote-1',
        choice: {
          agent: 'codex',
          providerId: 'account:work',
          accountId: 'work',
          model: 'gpt-5.5',
          effort: 'high'
        }
      },
      fallbackContext(db, store)
    )
    const text = savedComment(store, uid)
    expect(text).toContain('--on build-mac')
    expect(text).toContain('--worktree id:wt_remote')
    expect(text).toContain(`--retry-of ${dispatch.id}`)
  } finally {
    db.close()
  }
})

it('keeps --on and workspace for a server-owned remote dispatch', async () => {
  const db = new OrchestrationDb(':memory:')
  const store = BotItemsStore.open(':memory:')
  stores.push(store)
  try {
    const run = db.createRun({
      objective: 'Remote run',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: null
    })
    const link = openRemoteRunLink(db, run.id, SERVER)
    reserveRemotePlacement(db, {
      link,
      taskId: 'task_remoteowned',
      requestKey: 'key_remote',
      create: { spec: 'Remote owned work' },
      creator: { kind: 'system' }
    })
    recordRemoteStart(db, {
      conversationId: link.conversation_id,
      taskId: 'task_remoteowned',
      dispatchId: 'ctx_remoteowned',
      requestKey: 'key_remote',
      worktreeId: 'wt_remoteowned'
    })
    const { uid } = store.add(
      {
        ownerBotId: BOT.botId,
        chatId: BOT.chatId,
        source: { kind: 'home', title: null },
        title: 'Ship remote owned',
        status: 'working',
        links: []
      },
      BOT
    )
    store.usageLimitWait(uid, 'Claude usage resets Dec 15, 12:00 PM')
    await BOT_ITEM_OWNER_QUOTA_FALLBACK_METHOD.handler(
      {
        botId: BOT.botId,
        item: uid,
        dispatchId: 'ctx_remoteowned',
        requestId: 'remote-2',
        choice: {
          agent: 'claude',
          providerId: 'account:work',
          accountId: 'work',
          model: 'claude-sonnet-4-6'
        }
      },
      fallbackContext(db, store)
    )
    const text = savedComment(store, uid)
    expect(text).toContain('--on build-mac')
    expect(text).toContain('--task task_remoteowned')
    expect(text).toContain('--worktree id:wt_remoteowned')
  } finally {
    db.close()
  }
})

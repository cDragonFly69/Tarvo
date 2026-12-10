// @tavro-isolated-worker -- the test owns a temporary SQLite profile and both worker lifetimes.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import os, { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { runtimeApi } from '../../preload/api/runtime/runtime-bridge'
import { agentJournalItemKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import { isAdmissibleAgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-schemas'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { RuntimeRpcEnvelopeSchema } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { CODEX_STRUCTURED_AGENT } from '../codex/structured/launch/codex-structured-agent-definition'
import { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { createStructuredAgentSessionLogger } from '../native-chat/agent-session-wire/host/structured-agent-session-logger'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { createTestParams } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-create.test-fixture'
import type { StructuredAgentSessionAdapter } from '../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { structuredAgentsDeclaringNothing } from '../native-chat/agent-session-wire/providers/testing/structured-agent-session-adapter-router.test-fixture'
import {
  closeTestAgentSessionDatabase,
  openTestAgentSessionDatabase,
  openTestAgentSessionRecordStore
} from '../runtime/agent-session/records/agent-session-record-store-test-harness'
import { RuntimeMachineName } from '../runtime/hosts/platform-probe/runtime-machine-name'
import { TavroRuntimeService } from '../runtime/tavro-runtime'
import { registerRuntimeHandlers } from './runtime'

type FixtureSender = EventEmitter & { id: number; mainFrame: object }
type FixtureInvoke = { sender: FixtureSender; senderFrame: object }
type FixtureHandler = (event: FixtureInvoke, args: unknown) => unknown

const ipc = vi.hoisted(() => ({
  handlers: new Map<string, FixtureHandler>(),
  invoke: vi.fn<(channel: string, args: unknown) => Promise<unknown>>()
}))

vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: () => null },
  ipcMain: {
    handle: (name: string, handler: FixtureHandler) => ipc.handlers.set(name, handler),
    removeHandler: (name: string) => ipc.handlers.delete(name),
    on: vi.fn(),
    removeAllListeners: vi.fn()
  },
  ipcRenderer: { invoke: ipc.invoke }
}))

const session = 'fixture-desktop-history-cursor'
const firstIdentity = { provider: 'tavro', clientMessageId: 'fixture-message-a' } as const
const secondIdentity = { provider: 'tavro', clientMessageId: 'fixture-message-b' } as const
const firstId = agentJournalItemKey(firstIdentity)
const secondId = agentJournalItemKey(secondIdentity)
const cursorSchema = z.object({
  epoch: z.string().min(1),
  sequence: z.number().int().nonnegative()
})
type Cursor = z.infer<typeof cursorSchema>

const historySchema = z.object({
  ok: z.literal(true),
  page: z.object({
    items: z.array(z.custom<AgentJournalRenderItem>(isAdmissibleAgentJournalRenderItem)),
    liveCursor: cursorSchema,
    window: z.object({ nextCursor: cursorSchema }),
    hasNewer: z.boolean()
  })
})

const message = (text: string): AgentJournalRenderItem['body'] => ({
  kind: 'message',
  role: 'assistant',
  blocks: [{ type: 'text', text }]
})

function registerLoopback(senderId: number) {
  const sender = Object.assign(new EventEmitter(), { id: senderId, mainFrame: {} })
  // Keep the runtime/dispatcher/registry real; only the outer desktop transport loops back.
  registerRuntimeHandlers(new TavroRuntimeService(null))
  ipc.invoke.mockImplementation(async (channel, args) => {
    expect(channel).toBe('runtime:call')
    const call = ipc.handlers.get(channel)
    assert(call)
    return structuredClone(
      await call({ sender, senderFrame: sender.mainFrame }, structuredClone(args))
    )
  })
  return sender
}

async function history(direction: 'tail' | 'after', cursor?: Cursor) {
  const response = RuntimeRpcEnvelopeSchema.parse(
    await runtimeApi.call({
      method: 'agentSession.history',
      params: { sessionId: session, direction, ...(cursor ? { cursor } : {}) }
    })
  )
  assert(!('_keepalive' in response) && response.ok)
  return historySchema.parse(response.result).page
}

it('resumes a saved desktop history cursor through the registered IPC handler after reopening its journal workers', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-desktop-history-43-'))
  let providerAttempts = 0
  const providerUnexpected = (): never => {
    providerAttempts++
    throw new Error('A synthetic closed history read must not call a provider')
  }
  const adapter: StructuredAgentSessionAdapter = {
    open: providerUnexpected,
    acquire: providerUnexpected,
    dispatch: providerUnexpected,
    cancelTurn: providerUnexpected,
    answerPrompt: providerUnexpected,
    setOption: providerUnexpected
  }
  const open = async () => {
    const database = await openTestAgentSessionDatabase(directory)
    const store = await openTestAgentSessionRecordStore(directory)
    const host = new StructuredAgentSessionHost({
      store,
      journalDatabase: database,
      agents: structuredAgentsDeclaringNothing([CODEX_STRUCTURED_AGENT]),
      adapter,
      claimKeyId: 'fixture-desktop-journal',
      mintSpawnToken: providerUnexpected,
      probeOwner: async () => ({ outcome: 'pid-absent' }),
      now: () => 1_800_000_000_000,
      logger: createStructuredAgentSessionLogger()
    })
    setStructuredAgentSessionHost(host)
    return { database, host }
  }

  // Runtime startup normally probes the machine's display name, which history does not need.
  const hostname = vi.spyOn(os, 'hostname').mockReturnValue('tavro-journal-fixture')
  const machineNameProbe = vi
    .spyOn(RuntimeMachineName.prototype, 'start')
    .mockReturnValue(undefined)
  let installedHost: StructuredAgentSessionHost | undefined
  let activeRenderer: FixtureSender | undefined
  try {
    const before = await open()
    installedHost = before.host
    const oldRenderer = registerLoopback(70)
    activeRenderer = oldRenderer
    const caller = { callerKey: 'fixture-desktop-user' }
    const params = createTestParams(
      undefined,
      { accountHome: { variable: 'CODEX_HOME', path: join(directory, 'unused-synthetic-home') } },
      session
    )
    const created = await before.host.create(caller, params)
    assert(created.ok && created.fence !== undefined)
    const fence = created.fence
    const journal = before.host.collaboratorsForTests().sessions.get(session)?.journal
    assert(journal)
    await journal.write({
      kind: 'lifecycle',
      input: {
        settlementId: 'fixture-initial-message',
        fence,
        mutations: [
          {
            kind: 'item',
            identity: firstIdentity,
            body: message('initial'),
            turnScope: { kind: 'thread' },
            observedAt: 1_800_000_000_001
          }
        ]
      }
    })
    const original = await history('tail')
    expect(original.items).toMatchObject([
      { itemId: firstId, revision: 1, body: message('initial') }
    ])
    const initialEntry = original.items[0]
    assert(initialEntry)
    const checkpoint = original.liveCursor
    await journal.write({
      kind: 'lifecycle',
      input: {
        settlementId: 'fixture-update-and-append',
        fence,
        mutations: [
          {
            kind: 'item',
            identity: firstIdentity,
            body: message('revised'),
            turnScope: { kind: 'thread' },
            observedAt: 1_800_000_000_002
          },
          {
            kind: 'item',
            identity: secondIdentity,
            body: message('second'),
            turnScope: { kind: 'thread' },
            observedAt: 1_800_000_000_003
          }
        ]
      }
    })

    oldRenderer.emit('destroyed')
    activeRenderer = undefined
    await before.host.flushAllStreamedEvents()
    setStructuredAgentSessionHost(null)
    installedHost = undefined
    await closeTestAgentSessionDatabase(directory)

    const after = await open()
    installedHost = after.host
    expect(after.database).not.toBe(before.database)
    expect(after.host).not.toBe(before.host)
    expect(after.host.hasSession(session)).toBe(false)
    activeRenderer = registerLoopback(71)

    const resumed = await history('after', checkpoint)
    expect(resumed.items).toMatchObject([
      { itemId: firstId, sequence: initialEntry.sequence, revision: 2, body: message('revised') },
      { itemId: secondId, revision: 1, body: message('second') }
    ])
    expect(resumed.hasNewer).toBe(false)
    expect(resumed.liveCursor.epoch).toBe(checkpoint.epoch)
    expect(resumed.liveCursor.sequence).toBeGreaterThan(checkpoint.sequence)
    expect(resumed.window.nextCursor).toEqual(resumed.liveCursor)
    const repeated = await history('after', resumed.window.nextCursor)
    expect(repeated.items).toEqual([])
    expect(repeated.window.nextCursor).toEqual(resumed.window.nextCursor)
    expect(providerAttempts).toBe(0)
    expect(ipc.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      'runtime:call',
      'runtime:call',
      'runtime:call'
    ])
  } finally {
    try {
      activeRenderer?.emit('destroyed')
      await installedHost?.flushAllStreamedEvents()
    } finally {
      machineNameProbe.mockRestore()
      hostname.mockRestore()
      setStructuredAgentSessionHost(null)
      ipc.handlers.clear()
      ipc.invoke.mockReset()
      await closeTestAgentSessionDatabase(directory)
      await rm(directory, { recursive: true, force: true })
    }
  }
})

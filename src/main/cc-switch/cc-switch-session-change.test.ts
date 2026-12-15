import { afterEach, expect, test, vi } from 'vitest'
import type { CcSwitchApp, CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { encodeAgentSessionRecord } from '../../shared/agent-session/lifecycle/records/agent-session-record-stored-form'
import { isPersistedAgentSessionObservationRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../shared/agent-session/journal/agent-session-journal-types'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { HOST_TEST_SESSION as SESSION } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { sessionCcSwitchSelection } from './cc-switch-session-policy'
import { changeCcSwitchSessionRoute } from './cc-switch-session-selection'

let rig: QueuedMessageTestRig | undefined
afterEach(async () => rig?.dispose())

function binding(app: CcSwitchApp, suffix = 'a'): CcSwitchRouteBinding {
  return {
    route: { app, providerId: `ccs-${suffix.repeat(64)}`, model: 'chosen-model', effort: 'high' },
    endpointIdentity: 'f'.repeat(64)
  }
}

async function chat(app: CcSwitchApp, history = true, routed = false) {
  rig = await createQueuedMessageTestRig({
    ...(app === 'claude' ? { agent: app } : {}),
    restartable: true
  })
  const current = rig
  const idle = () =>
    eventually(() => {
      expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child?.phase).toBe('ready')
      expect(
        current.host.collaboratorsForTests().conversationDelivery.loop.isRunning(SESSION)
      ).toBe(false)
    })
  await idle()
  if (routed) {
    await select(current, binding(app, 'b'))
  }
  if (history) {
    await current.settleAccepted(await current.workingSend(), 'first')
    await idle()
  }
  return current
}

async function select(
  current: QueuedMessageTestRig,
  next: CcSwitchRouteBinding | null,
  nativeModel?: string
) {
  await changeCcSwitchSessionRoute(current.host, SESSION, next, nativeModel)
  return current.store.requireWritableRecord(SESSION)
}

test.each(['claude', 'codex'] as const)(
  'an idle %s history keeps its identity while the next send uses the new route',
  async (app) => {
    const current = await chat(app, true, true)
    const before = current.store.getRecord(SESSION)!
    expect(current.store.admittedSendCount(SESSION)).toBeGreaterThan(0)
    expect(
      sessionCcSwitchSelection(before, !(await current.host.launchChanges().canChange(SESSION)))
        .canChange
    ).toBe(true)
    const changed = await select(current, binding(app))
    expect(changed.providerHandleChain).toEqual(before.providerHandleChain)
    expect(changed.lease.claimStatus).toBe('released')
    expect(changed.options).toMatchObject({ model: 'chosen-model', effort: 'high' })
    expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child).toBeNull()
    const { id, result } = current.send('continue with the new provider', undefined, {
      fence: changed.lease.runtimeFence
    })
    expect(await result).toMatchObject({ ok: true })
    await eventually(async () => expect((await current.submission(id))?.handedOverAt).toBeDefined())
    expect(current.store.getRecord(SESSION)?.providerHandleChain.at(-1)?.handle).toEqual(
      before.providerHandleChain.at(-1)?.handle
    )
    expect((await current.submission(id))?.options).toMatchObject({
      model: 'chosen-model',
      effort: 'high'
    })
  }
)

test.each(['native', 'cc-switch'] as const)(
  'a saved Codex %s chat saves a cross-source switch without erasing history',
  async (source) => {
    const current = await chat('codex', true, source === 'cc-switch')
    const before = current.store.requireWritableRecord(SESSION)
    await select(current, source === 'native' ? binding('codex') : null)
    const after = current.store.requireWritableRecord(SESSION)
    expect(after.ccSwitch).toEqual(source === 'native' ? binding('codex') : undefined)
    expect(after.providerHandleChain).toEqual(before.providerHandleChain)
  }
)

test('a returned failed send can switch provider and retry with the new route options', async () => {
  const current = await chat('codex', false)
  const first = binding('codex', 'a')
  first.route.model = 'provider-one-model'
  first.route.effort = 'low'
  await select(current, first)
  await current.host
    .collaboratorsForTests()
    .lifetime.stopAgent(SESSION, { cause: 'evict', resting: true })

  current.failNextStart(new Error('the selected provider could not start'))
  const failed = current.send('retry this message with another provider')
  expect(await failed.result).toMatchObject({ ok: true })
  await eventually(async () => {
    expect(await current.drafts()).toContainEqual({ messageId: failed.id, state: 'returned' })
    expect(await current.host.launchChanges().canChange(SESSION)).toBe(true)
  })

  const next = binding('codex', 'b')
  next.route.model = 'provider-two-model'
  next.route.effort = 'high'
  await select(current, next)
  expect(await current.sendNow(failed.id)).toMatchObject({ ok: true })
  await eventually(async () => {
    expect((await current.handoff(failed.id))?.options).toMatchObject({
      model: 'provider-two-model',
      effort: 'high'
    })
  })
})

test('an idle Claude client history can change to CC Switch and restore the client model', async () => {
  const current = await chat('claude')
  await select(current, binding('claude'))
  const restored = await select(current, null, 'client-model')
  expect(restored.ccSwitch).toBeUndefined()
  expect(restored.options?.model).toBe('client-model')
})

test('clearing an explicit route can retain the client model and effort', async () => {
  const current = await chat('claude')
  await select(current, binding('claude'))
  const restored = await changeCcSwitchSessionRoute(
    current.host,
    SESSION,
    null,
    'client-model',
    undefined,
    undefined,
    'high'
  )
  expect(restored.route).toBeNull()
  expect(current.store.requireWritableRecord(SESSION).options).toMatchObject({
    model: 'client-model',
    effort: 'high'
  })
})

test('a saved official Codex route survives encoding and switching authentication sources', async () => {
  const current = await chat('codex', false)
  const official: CcSwitchRouteBinding = { ...binding('codex'), source: 'official' }
  const selected = await select(current, official)
  const encoded = encodeAgentSessionRecord(selected)
  expect(encoded.ccSwitch).toEqual(official)
  expect(isPersistedAgentSessionObservationRecord(encoded)).toBe(true)
  expect(
    isPersistedAgentSessionObservationRecord({
      ...encoded,
      ccSwitch: { ...official, source: 'unknown' }
    })
  ).toBe(false)
  await current.settleAccepted(await current.workingSend(), 'official-first')
  await eventually(() =>
    expect(current.host.collaboratorsForTests().conversationDelivery.loop.isRunning(SESSION)).toBe(
      false
    )
  )
  const before = current.store.requireWritableRecord(SESSION)
  for (const next of [binding('codex', 'b'), null]) {
    await select(current, next)
    expect(current.store.requireWritableRecord(SESSION).ccSwitch).toEqual(next ?? undefined)
  }
  const retained = await select(current, { ...binding('codex', 'b'), source: 'official' })
  expect(retained.providerHandleChain).toEqual(before.providerHandleChain)
})

test('a prewarmed chat can select an API and return to client configuration without discarding its handle', async () => {
  const current = await chat('codex', false)
  const before = current.store.getRecord(SESSION)!
  expect(before.providerHandleChain.length).toBeGreaterThan(0)
  await select(current, binding('codex'))
  const reset = await select(current, null, 'client-model')
  expect(reset.ccSwitch).toBeUndefined()
  expect(reset.ccSwitchReset).toBe(true)
  expect(reset.options?.model).toBe('client-model')
  expect(reset.providerHandleChain).toEqual(before.providerHandleChain)
  expect(encodeAgentSessionRecord(reset).ccSwitchReset).toBe(true)
  expect(isPersistedAgentSessionObservationRecord(encodeAgentSessionRecord(reset))).toBe(true)
  expect(
    isPersistedAgentSessionObservationRecord({
      ...encodeAgentSessionRecord(reset),
      ccSwitchReset: false
    })
  ).toBe(false)
  expect(
    isPersistedAgentSessionObservationRecord({
      ...encodeAgentSessionRecord(reset),
      ccSwitch: binding('codex')
    })
  ).toBe(false)
  const reselected = await select(current, binding('codex', 'b'))
  expect(reselected.ccSwitchReset).toBeUndefined()
  expect(reselected.ccSwitch).toEqual(binding('codex', 'b'))
})

test('a running or queued send keeps its process and route until it is finished', async () => {
  const current = await chat('claude')
  await current.workingSend()
  const before = current.store.getRecord(SESSION)!
  const child = current.host.collaboratorsForTests().sessions.get(SESSION)?.child
  const queued = current.send('queued follow-up', 'queue-if-active')
  expect(await queued.result).toMatchObject({ ok: true })
  expect(await current.host.launchChanges().canChange(SESSION)).toBe(false)
  await expect(select(current, binding('claude'))).rejects.toThrow(
    'current work and queued messages'
  )
  expect(current.store.getRecord(SESSION)?.ccSwitch).toEqual(before.ccSwitch)
  expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child).toBe(child)
  expect(child?.close).toBeUndefined()
})

test.each(['claude', 'codex'] as const)(
  'a running %s chat can update model and reasoning level on the same source for subsequent turns without stopping',
  async (app) => {
    const current = await chat(app, true, true)
    const activeTurn = await current.workingSend()
    const before = current.store.requireWritableRecord(SESSION)
    const child = current.host.collaboratorsForTests().sessions.get(SESSION)?.child
    expect(child).not.toBeNull()

    const busySelection = sessionCcSwitchSelection(
      before,
      !(await current.host.launchChanges().canChange(SESSION))
    )
    expect(busySelection.canChange).toBe(false)
    expect(busySelection.canChangeOptions).toBe(true)

    const updatedBinding: CcSwitchRouteBinding = {
      ...before.ccSwitch!,
      route: { ...before.ccSwitch!.route, model: 'next-turn-model', effort: 'medium' }
    }
    const afterSelection = await changeCcSwitchSessionRoute(
      current.host,
      SESSION,
      updatedBinding,
      undefined,
      true
    )
    expect(afterSelection.canChange).toBe(false)
    expect(afterSelection.canChangeOptions).toBe(true)
    expect(afterSelection.route).toEqual(updatedBinding.route)
    expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child).toBe(child)
    expect(child?.close).toBeUndefined()
    expect(current.store.getRecord(SESSION)?.options).toMatchObject({
      model: 'next-turn-model',
      effort: 'medium'
    })

    // Switching to another provider is still refused while the turn is active.
    await expect(select(current, binding(app, 'c'))).rejects.toThrow(
      'current work and queued messages'
    )

    // Clearing effort back to default also updates without interrupting the running turn.
    const defaultEffortBinding: CcSwitchRouteBinding = {
      ...before.ccSwitch!,
      route: { app, providerId: before.ccSwitch!.route.providerId, model: 'next-turn-model' }
    }
    await changeCcSwitchSessionRoute(current.host, SESSION, defaultEffortBinding)
    expect(current.store.getRecord(SESSION)?.ccSwitch).toEqual(defaultEffortBinding)
    expect(current.store.getRecord(SESSION)?.options?.effort).toBeUndefined()
    expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child).toBe(child)

    // In-flight ran-options reporting the prior effort must not throw or restore the cleared effort.
    const afterRanOptions = await current.store.updateRecord(SESSION, {
      kind: 'ran-options',
      args: {
        sessionId: SESSION,
        fence: current.store.requireWritableRecord(SESSION).lease.runtimeFence,
        model: 'next-turn-model',
        options: { effort: 'high' },
        models: undefined,
        now: Date.now()
      }
    })
    expect(afterRanOptions.options?.effort).toBeUndefined()

    // Re-apply an explicit effort before queuing a follow-up so the drained turn carries it.
    await changeCcSwitchSessionRoute(current.host, SESSION, updatedBinding, undefined, true)
    const queued = current.send('queued with updated model', 'queue-if-active')
    expect(await queued.result).toMatchObject({ ok: true })
    await current.settleAccepted(activeTurn, 'active-done')
    await eventually(async () => expect((await current.handoff(queued.id))?.options).toBeDefined())
    expect((await current.handoff(queued.id))?.options).toMatchObject({
      model: 'next-turn-model',
      effort: 'medium'
    })
  }
)

test('updating model on the same source while idle keeps canChange true', async () => {
  const current = await chat('codex', true, true)
  const before = current.store.requireWritableRecord(SESSION)
  const nextBinding: CcSwitchRouteBinding = {
    ...before.ccSwitch!,
    route: { ...before.ccSwitch!.route, model: 'idle-updated-model', effort: 'low' }
  }
  const selection = await changeCcSwitchSessionRoute(
    current.host,
    SESSION,
    nextBinding,
    undefined,
    true
  )
  expect(selection.canChange).toBe(true)
  expect(selection.canChangeOptions).toBe(true)
  expect(selection.route).toEqual(nextBinding.route)
})

test('unproven child exit cannot commit a new API route', async () => {
  const current = await chat('codex')
  current.closeSession.mockResolvedValue(false)
  current.releaseAcquisition.mockResolvedValue(false)
  await expect(select(current, binding('codex'))).rejects.toThrow()
  expect(current.store.getRecord(SESSION)?.ccSwitch).toBeUndefined()
  current.closeSession.mockResolvedValue(true)
  current.releaseAcquisition.mockResolvedValue(true)
})

test('provider work arriving during the idle check keeps the old process and route', async () => {
  const current = await chat('codex')
  const session = current.host.collaboratorsForTests().sessions.get(SESSION)!
  const child = session.child
  const read = session.journal.reads.work.bind(session.journal.reads)
  let injected = false
  vi.spyOn(session.journal.reads, 'work').mockImplementation(async (request) => {
    const answer = await read(request)
    if (!injected && request.operation.kind === 'child-work') {
      injected = true
      current
        .providerEvents()
        .appendItem(
          { provider: 'codex', threadId: 'thread-alpha', turnId: 'autonomous', ordinal: 0 },
          { kind: 'turn', turnId: 'autonomous', state: 'running' },
          { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
        )
      await current.host.flushStreamedEvents(SESSION)
    }
    return answer
  })
  await expect(select(current, binding('codex'))).rejects.toThrow(
    'current work and queued messages'
  )
  expect(injected).toBe(true)
  expect(session.child).toBe(child)
  expect(child?.close).toBeUndefined()
  expect(current.store.getRecord(SESSION)?.ccSwitch).toBeUndefined()
})

test('an idle worker with an open bot dispatch can switch API providers between turns', async () => {
  rig = await createQueuedMessageTestRig({
    restartable: true,
    hostDeps: { hasOpenDispatch: () => true }
  })
  const current = rig
  await eventually(() => {
    expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child?.phase).toBe('ready')
  })
  await current.settleAccepted(await current.workingSend(), 'first')
  await eventually(() => {
    expect(current.host.collaboratorsForTests().conversationDelivery.loop.isRunning(SESSION)).toBe(
      false
    )
  })
  expect(await current.host.launchChanges().canChange(SESSION)).toBe(true)
  const changed = await select(current, binding('codex'))
  expect(changed.ccSwitch).toEqual(binding('codex'))
  expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child).toBeNull()
})

test('an idle worker with an open bot dispatch releases its child on forced account-switch release while keeping its handle', async () => {
  rig = await createQueuedMessageTestRig({
    restartable: true,
    hostDeps: { hasOpenDispatch: () => true }
  })
  const current = rig
  await eventually(() => {
    expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child?.phase).toBe('ready')
  })
  await current.settleAccepted(await current.workingSend(), 'first')
  await eventually(() => {
    expect(current.host.collaboratorsForTests().conversationDelivery.loop.isRunning(SESSION)).toBe(
      false
    )
  })
  await current.host.releaseIdleSession(SESSION, false)
  expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child).not.toBeNull()

  await current.host.releaseIdleSession(SESSION, true)
  const session = current.host.collaboratorsForTests().sessions.get(SESSION)
  expect(session).toBeDefined()
  expect(session?.child).toBeNull()
})

test('an idle worker with an open bot dispatch retires an outgrown account child before the next send', async () => {
  let accountHome: { variable: string; path: string } = {
    variable: 'CODEX_HOME',
    path: '/tmp/account-a'
  }
  rig = await createQueuedMessageTestRig({
    restartable: true,
    acquiredAccountHome: () => accountHome,
    hostDeps: {
      hasOpenDispatch: () => true,
      launchAccountHome: async () => accountHome
    }
  })
  const current = rig
  await eventually(() => {
    expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child?.phase).toBe('ready')
  })
  await current.settleAccepted(await current.workingSend(), 'first')
  await eventually(() => {
    expect(current.host.collaboratorsForTests().conversationDelivery.loop.isRunning(SESSION)).toBe(
      false
    )
  })
  const beforeChild = current.host.collaboratorsForTests().sessions.get(SESSION)?.child
  expect(beforeChild?.accountHome).toEqual({ variable: 'CODEX_HOME', path: '/tmp/account-a' })
  accountHome = { variable: 'CODEX_HOME', path: '/tmp/account-b' }

  const { id, result } = current.send('continue on new account')
  expect(await result).toMatchObject({ ok: true })
  await eventually(async () => expect((await current.submission(id))?.handedOverAt).toBeDefined())
  const afterChild = current.host.collaboratorsForTests().sessions.get(SESSION)?.child
  expect(afterChild).not.toBeNull()
  expect(afterChild).not.toBe(beforeChild)
  expect(afterChild?.accountHome).toEqual({ variable: 'CODEX_HOME', path: '/tmp/account-b' })
})

import assert from 'node:assert/strict'
import { expect, it, vi } from 'vitest'
import { MOBILE_DESKTOP_RELAY_RUNTIME_CAPABILITY } from '../../../../src/shared/remote-runtime/relay/mobile-desktop-relay-contract'
import { MobileSessionTabsStreamHealth } from '../../session/tabs/mobile-session-tabs-stream-health'
import { rpcClientForExecutionHost } from '../../worktree/execution-hosts/execution-host-scoped-rpc-client'
import type { RpcClient } from '../rpc/rpc-client-contract'
import type { RpcRequestFrame } from '../rpc/rpc-envelope-fields'
import { isRpcResponse } from '../rpc/rpc-response-shape'
import { RpcClientStreamRegistry } from '../rpc/rpc-client-stream-registry'
import type { ConnectionState } from './connection-state'
import { createStableLogicalRpcClient } from './stable-logical-rpc-client'

const SUBSCRIBE = 'session.tabs.subscribe'
const WORKTREE = 'id:synthetic-worktree'
const EXECUTION_HOST = 'runtime:synthetic-owner'
const ENVELOPE = { executionHost: EXECUTION_HOST }

function physical(label: string, writable = true) {
  const writes: RpcRequestFrame[] = []
  const stateListeners = new Set<(next: ConnectionState) => void>()
  let state: ConnectionState = 'connected'
  let count = 0
  const registry = new RpcClientStreamRegistry({
    nextId: () => [label, ++count].join('-'),
    getState: () => state,
    sendFrame: (frame) => {
      writes.push(frame)
      return writable
    }
  })
  const sendRequest = vi.fn<RpcClient['sendRequest']>()
  const close = vi.fn(() => {
    state = 'disconnected'
    for (const listener of stateListeners) {
      listener(state)
    }
  })
  const client: RpcClient = {
    sendRequest,
    subscribe: registry.subscribe.bind(registry),
    getState: () => state,
    onStateChange: (listener) => {
      stateListeners.add(listener)
      return () => {
        stateListeners.delete(listener)
      }
    },
    getReconnectAttempt: () => 0,
    getLastConnectedAt: () => null,
    updateTerminalSubscriptionViewport: () => {},
    notifyForeground: () => {},
    close
  }
  function deliver(id: string, result: unknown): boolean {
    const wire: unknown = JSON.parse(JSON.stringify({ id, ok: true, streaming: true, result }))
    assert(isRpcResponse(wire))
    return registry.handleResponse(wire)
  }
  return { client, writes, sendRequest, close, registry, deliver }
}

function openFixture() {
  const previous = physical('previous')
  const logical = createStableLogicalRpcClient(previous.client, 'relay')
  const scoped = rpcClientForExecutionHost(
    logical,
    [MOBILE_DESKTOP_RELAY_RUNTIME_CAPABILITY],
    EXECUTION_HOST
  )
  assert(scoped)
  return { previous, logical, scoped }
}

it('starts a same-owner list recovery if the new connection cannot write its tab opener', async () => {
  const { previous, logical, scoped } = openFixture()
  const replacement = physical('replacement', false)
  const recovered = { tabs: ['synthetic-server-tab'] }
  replacement.sendRequest.mockResolvedValue({ id: 'fallback', ok: true, result: recovered })
  const observe = vi.fn()
  const consumed = vi.fn()
  const controller = new MobileSessionTabsStreamHealth<{ tabs: string[] }, string>({
    client: scoped,
    scope: WORKTREE,
    apply: (result) => ({ accepted: true, effectiveTabs: result.tabs }),
    consumeAccepted: consumed,
    hasRecoveryNeed: () => false
  })
  const subscription = controller.beginSubscription()
  const stop = scoped.subscribe(SUBSCRIBE, { worktree: WORKTREE }, (result) => {
    observe(logical.getActivePath(), logical.getGeneration(), result)
    subscription.listener(result)
  })
  controller.setReconciliationActive(true)
  try {
    await logical.migrateTo(replacement.client, 'lan')
    expect(replacement.writes).toEqual([
      { id: 'replacement-1', method: SUBSCRIBE, params: { worktree: WORKTREE }, envelope: ENVELOPE }
    ])
    // The real direct stream registry ends an opener when its initial send fails.
    expect(replacement.registry.size()).toBe(0)
    expect(previous.close).toHaveBeenCalledTimes(1)
    expect
      .soft(observe.mock.calls)
      .toEqual([['lan', 2, { type: 'error', message: 'Connection interrupted' }]])
    expect(replacement.sendRequest.mock.calls).toEqual([
      ['session.tabs.list', { worktree: WORKTREE }, { envelope: ENVELOPE }]
    ])
    expect(previous.sendRequest).not.toHaveBeenCalled()
    await vi.waitFor(() =>
      expect(consumed.mock.calls).toEqual([[recovered, recovered.tabs, 'list']])
    )
    expect(replacement.sendRequest).toHaveBeenCalledTimes(1)
  } finally {
    controller.dispose()
    stop()
    logical.close()
  }
})

it('retains the route and worktree for successful replay and ignores the previous stream', async () => {
  const { previous, logical, scoped } = openFixture()
  const replacement = physical('replacement')
  const onFrame = vi.fn()
  const stop = scoped.subscribe(SUBSCRIBE, { worktree: WORKTREE }, onFrame)
  try {
    const previousPage = { type: 'snapshot', tabs: ['previous-tab'] }
    const replacementPage = { type: 'snapshot', tabs: ['replacement-tab'] }
    expect(previous.deliver('previous-1', previousPage)).toBe(true)
    await logical.migrateTo(replacement.client, 'lan')
    expect(replacement.writes).toEqual([
      { id: 'replacement-1', method: SUBSCRIBE, params: { worktree: WORKTREE }, envelope: ENVELOPE }
    ])
    expect(previous.writes[1]).toEqual({
      id: 'previous-2',
      method: 'session.tabs.unsubscribe',
      params: { worktree: WORKTREE, subscriptionId: 'previous-1' },
      envelope: ENVELOPE
    })
    previous.deliver('previous-1', { type: 'updated', tabs: ['late-tab'] })
    expect(onFrame.mock.calls).toEqual([[previousPage]])
    expect(replacement.deliver('replacement-1', replacementPage)).toBe(true)
    expect(onFrame.mock.calls).toEqual([[previousPage], [replacementPage]])
  } finally {
    stop()
    logical.close()
  }
})

it('does not deliver an opener error to a subscription retired during cutover', async () => {
  const { logical, scoped } = openFixture()
  const replacement = physical('replacement', false)
  const onFrame = vi.fn()
  const stop = scoped.subscribe(SUBSCRIBE, { worktree: WORKTREE }, onFrame)
  const stopListener = logical.onStateChange(() => {
    if (logical.getGeneration() === 2) {
      stop()
    }
  })
  try {
    await logical.migrateTo(replacement.client, 'lan')
    expect(replacement.writes).toHaveLength(1)
    expect(replacement.registry.size()).toBe(0)
    expect(onFrame).not.toHaveBeenCalled()
  } finally {
    stopListener()
    stop()
    logical.close()
  }
})

it('keeps the old read stream when an authenticated replacement is superseded', async () => {
  const { previous, logical, scoped } = openFixture()
  const rejected = physical('superseded', false)
  const onFrame = vi.fn()
  const stop = scoped.subscribe(SUBSCRIBE, { worktree: WORKTREE }, onFrame)
  try {
    await expect(logical.migrateTo(rejected.client, 'lan', undefined, () => true)).rejects.toThrow(
      'migration superseded'
    )
    expect(rejected.close).toHaveBeenCalledTimes(1)
    expect(rejected.writes).toEqual([])
    expect(previous.close).not.toHaveBeenCalled()
    expect(logical.getGeneration()).toBe(1)
    const page = { type: 'snapshot', tabs: ['still-active'] }
    previous.deliver('previous-1', page)
    expect(onFrame.mock.calls).toEqual([[page]])
  } finally {
    stop()
    logical.close()
  }
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { BotWorkerMention } from '../../../../shared/bots/bot-worker-mention'
import type { CcSwitchRouteBinding } from '../../../../shared/cc-switch/cc-switch-types'
import { checkedWorkerRoute } from './bots-worker-route'

const state = vi.hoisted(() => ({
  workersByBot: new Map<string, BotWorkerMention[]>(),
  records: new Map<string, AgentSessionRecord>(),
  bindResult: null as null | CcSwitchRouteBinding,
  bindError: null as null | Error,
  bindCalls: [] as unknown[]
}))

vi.mock('./bots-items-caller', () => ({
  itemsWriter: (sessionId: string | undefined) => ({ bot: { id: sessionId ?? '' } })
}))

vi.mock('../../../bots/bot-worker-routes', () => ({
  readBotWorkerRoutes: async (
    _index: unknown,
    bot: { id: string },
    _settings: unknown,
    ids?: readonly string[]
  ) =>
    (state.workersByBot.get(bot.id) ?? []).filter(
      (worker) => !ids || ids.includes(worker.dispatchId)
    )
}))

vi.mock('../../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({
    deps: { store: { getRecord: (sessionId: string) => state.records.get(sessionId) ?? null } }
  })
}))

vi.mock('../../../cc-switch/cc-switch-route-worker-client', () => ({
  bindCcSwitchCliRouteOffMain: async (route: unknown) => {
    state.bindCalls.push(route)
    if (state.bindError) {
      throw state.bindError
    }
    return state.bindResult
  }
}))

const contextFor = (botId: string) =>
  ({
    runtime: {
      botChatTreeIndex: {},
      requireStore: () => ({ getSettings: () => ({}) })
    },
    orchestrationCaller: { sessionId: botId }
  }) as unknown as Parameters<typeof checkedWorkerRoute>[1]

const workerOf = (overrides: Partial<BotWorkerMention> = {}): BotWorkerMention => ({
  dispatchId: 'ctx_worker1234',
  sessionId: 'worker-session',
  title: 'Worker title',
  agent: 'codex',
  providerId: 'account:one',
  providerLabel: 'one@example.com',
  model: 'gpt-6.3-astra',
  effort: 'max',
  ...overrides
})

const bindingOf = (
  worker: BotWorkerMention,
  overrides: Partial<CcSwitchRouteBinding> = {}
): CcSwitchRouteBinding => ({
  route: {
    app: worker.agent,
    providerId: worker.providerId ?? 'account:one',
    model: worker.model,
    ...(worker.effort ? { effort: worker.effort } : {})
  },
  endpointIdentity: 'endpoint-one',
  ...overrides
})

const recordOf = (ccSwitch?: CcSwitchRouteBinding): AgentSessionRecord =>
  ({
    sessionId: 'worker-session',
    accountHome: { variable: 'CODEX_HOME', path: '/tmp/worker-home' },
    ...(ccSwitch ? { ccSwitch } : {})
  }) as AgentSessionRecord

describe('checkedWorkerRoute', () => {
  beforeEach(() => {
    state.workersByBot.clear()
    state.records.clear()
    state.bindResult = null
    state.bindError = null
    state.bindCalls = []
  })

  it('rejects a worker owned by another bot before binding its route', async () => {
    const worker = workerOf()
    state.workersByBot.set('bot-b', [worker])
    state.records.set('worker-session', recordOf(bindingOf(worker)))
    state.bindResult = bindingOf(worker)
    await expect(checkedWorkerRoute(worker.dispatchId, contextFor('bot-a'))).rejects.toMatchObject({
      code: 'invalid_argument',
      message: 'This worker route is unavailable to the calling bot.'
    })
    expect(state.bindCalls).toEqual([])
  })

  it('revalidates an explicit binding and the bound route source', async () => {
    const worker = workerOf()
    const binding = bindingOf(worker)
    state.workersByBot.set('bot-a', [worker])
    state.records.set('worker-session', recordOf(binding))
    state.bindResult = binding
    await expect(checkedWorkerRoute(worker.dispatchId, contextFor('bot-a'))).resolves.toEqual({
      agent: worker.agent,
      model: worker.model,
      effort: worker.effort,
      resolvedRoute: { binding }
    })
    expect(state.bindCalls).toEqual([
      {
        app: worker.agent,
        providerId: worker.providerId,
        model: worker.model,
        effort: worker.effort
      }
    ])

    state.records.set(
      'worker-session',
      recordOf({ ...binding, route: { ...binding.route, model: 'other-model' } })
    )
    await expect(checkedWorkerRoute(worker.dispatchId, contextFor('bot-a'))).rejects.toMatchObject({
      code: 'invalid_argument',
      message: 'The worker route changed. Select the worker again.'
    })

    state.bindCalls = []
    state.records.set('worker-session', recordOf(binding))
    state.bindResult = { ...binding, endpointIdentity: 'endpoint-two' }
    await expect(checkedWorkerRoute(worker.dispatchId, contextFor('bot-a'))).rejects.toMatchObject({
      code: 'invalid_argument',
      message: 'The worker provider changed. Select it again in the worker chat.'
    })
  })

  it('rechecks a subscription provider through account catalog binding and rejects changed results', async () => {
    const worker = workerOf({ providerId: 'account:missing', providerLabel: 'gone@example.com' })
    state.workersByBot.set('bot-a', [worker])
    state.records.set('worker-session', recordOf())
    state.bindResult = bindingOf(worker, { endpointIdentity: 'catalog-endpoint' })
    await expect(checkedWorkerRoute(worker.dispatchId, contextFor('bot-a'))).resolves.toMatchObject(
      {
        resolvedRoute: { binding: state.bindResult }
      }
    )
    expect(state.bindCalls).toEqual([
      {
        app: 'codex',
        providerId: 'account:missing',
        model: worker.model,
        effort: worker.effort
      }
    ])

    state.bindCalls = []
    state.bindError = new Error('Account is no longer available.')
    await expect(checkedWorkerRoute(worker.dispatchId, contextFor('bot-a'))).rejects.toThrow(
      'Account is no longer available.'
    )
    state.bindError = null
  })

  it('keeps the recorded account home for a native route without a binding', async () => {
    const worker = workerOf({ providerId: 'ccs-native', providerLabel: 'Native API' })
    state.workersByBot.set('bot-a', [worker])
    state.records.set('worker-session', recordOf())
    state.bindCalls = []
    await expect(checkedWorkerRoute(worker.dispatchId, contextFor('bot-a'))).resolves.toEqual({
      agent: worker.agent,
      model: worker.model,
      effort: worker.effort,
      resolvedRoute: { home: { variable: 'CODEX_HOME', path: '/tmp/worker-home' } }
    })
    expect(state.bindCalls).toEqual([])
  })
})

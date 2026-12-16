import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { CodexQuotaProtection } from './codex-quota-protection'
import { codexQuotaSnapshotFromRateLimits } from '../catalog/codex-quota-reserve-seed'
import type { CodexSession } from './codex-structured-session-state'
import { CodexPromptRegistry } from '../prompts/codex-prompt-registry'
import { createCodexDispatchEchoes } from '../turns/codex-structured-dispatch-echo'
import { createCodexTurnOpenWaits } from '../turns/codex-structured-turn-open-wait'
import { CodexBackgroundTaskTracker } from '../background-work/codex-background-task-tracker'
import { CodexSubagentExecutions } from '../background-work/codex-subagent-executions'
import { createCodexJournalTranslator } from '../journal/codex-structured-journal-translation'
import { agentJournalItemKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentJournalRenderItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { latestNativeChatPausedTurn } from '../../../../shared/native-chat/transcript/continuation/native-chat-paused-turn'
import { latestNativeChatUsageLimitCut } from '../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'

function provider(home: string, quota: { used: number }) {
  const executions = new CodexSubagentExecutions()
  const tracker = new CodexBackgroundTaskTracker('root', executions)
  const state = {
    goal: 'active',
    running: new Set(['root']),
    refuseInterrupt: false,
    hangInterrupt: false,
    hangGoalGet: false,
    failGoalGetOnce: false,
    beforeInterrupt: async () => {},
    interruptRequestedAt: null as number | null,
    interruptTimeoutMs: undefined as number | null | undefined,
    forceClosedAt: null as number | null,
    closeOptions: undefined as { brief?: boolean } | undefined
  }
  const report = () => ({
    rateLimits: {
      primary: {
        usedPercent: quota.used,
        windowDurationMins: 300,
        resetsAt: Date.now() / 1000 + 18000
      }
    }
  })
  const session: CodexSession = {
    codexHome: join(tmpdir(), 'quota-reserve-test', home),
    ended: false,
    fence: 1,
    acquisitionGeneration: 'test',
    threadId: 'root',
    authentication: 'official',
    options: new Map(),
    reportedOptions: {},
    activeTurnIds: new Set(['root-turn']),
    abortedTurnIds: new Set(),
    turnOpenWaits: createCodexTurnOpenWaits(),
    prompts: new CodexPromptRegistry(),
    dispatchEchoes: createCodexDispatchEchoes(),
    translator: null,
    backgroundTasks: tracker,
    connection: {
      pid: undefined,
      closed: false,
      notify: () => {},
      respond: () => {},
      respondWithError: () => {},
      close: async () => true,
      request: async (method, params, options) => {
        if (method === 'account/read') {
          return { account: { type: 'chatgpt' } }
        }
        if (method === 'account/rateLimits/read') {
          return report()
        }
        if (method === 'thread/goal/get') {
          if (state.hangGoalGet) {
            await new Promise((resolve) => setTimeout(resolve, options?.timeoutMs ?? 30_000))
            throw new Error('thread/goal/get timed out')
          }
          if (state.failGoalGetOnce) {
            state.failGoalGetOnce = false
            await new Promise((resolve) => setTimeout(resolve, options?.timeoutMs ?? 30_000))
            throw new Error('thread/goal/get timed out once')
          }
          return { goal: { status: state.goal } }
        }
        if (method === 'thread/goal/set') {
          state.goal = String(params?.status)
          return {}
        }
        if (method === 'turn/interrupt') {
          state.interruptRequestedAt ??= Date.now()
          state.interruptTimeoutMs = options?.timeoutMs
          await state.beforeInterrupt()
          if (state.hangInterrupt) {
            await new Promise((resolve) => setTimeout(resolve, options?.timeoutMs ?? 30_000))
            throw new Error('turn/interrupt timed out')
          }
          if (state.refuseInterrupt) {
            throw new Error('provider unavailable')
          }
          const threadId = String(params?.threadId)
          state.running.delete(threadId)
          if (threadId === 'root') {
            session.activeTurnIds?.clear()
          }
          tracker.observe({
            method: 'turn/completed',
            threadId,
            params: { turn: { id: params?.turnId, status: 'interrupted' } }
          })
          tracker.publishChildWork()
          return {}
        }
        throw new Error(`Unexpected RPC ${method}`)
      }
    },
    forceCloseUnexpected: async (_reason, options) => {
      state.forceClosedAt = Date.now()
      state.closeOptions = options
      session.ended = true
      state.running.clear()
      tracker.clear()
      return true
    }
  }
  const addChild = (threadId: string) => {
    state.running.add(threadId)
    executions.register(threadId, 'Child task', 'root')
    tracker.observe({
      method: 'turn/started',
      threadId,
      params: { turn: { id: `${threadId}-turn` } }
    })
    tracker.publishChildWork()
  }
  return { session, state, report, addChild }
}

describe('quota pause ownership', () => {
  it('offers a reserve continuation only after the original turn has ended', () => {
    const rows = new Map<string, AgentJournalRenderItem>()
    const translator = createCodexJournalTranslator({
      sessionId: 'session',
      primaryThreadId: () => 'root',
      sink: {
        appendItem: (identity, body, options) => {
          const itemId = agentJournalItemKey(identity)
          const prior = rows.get(itemId)
          rows.set(itemId, {
            itemId,
            body,
            revision: (prior?.revision ?? 0) + 1,
            sequence: prior?.sequence ?? rows.size + 1,
            observedAt: Date.now(),
            turnScope: options?.turnScope
          })
        },
        appendTombstone: () => {},
        publish: () => {}
      }
    })
    const send = (method: string, status: string) =>
      translator.handle({
        type: 'notification',
        sessionId: 'session',
        threadId: 'root',
        method,
        params: { threadId: 'root', turn: { id: 'turn', status } }
      })
    send('turn/started', 'inProgress')
    translator.quotaReserveReached?.('root', 'turn', { window: 'weekly' })
    expect(latestNativeChatPausedTurn([...rows.values()], [])).toBeNull()
    expect(latestNativeChatUsageLimitCut([...rows.values()], [])).toBeNull()
    send('turn/completed', 'interrupted')
    expect(latestNativeChatPausedTurn([...rows.values()], [])).toBe(
      'legacy:codex:session:turn-lifecycle%3Aturn'
    )
    expect(latestNativeChatUsageLimitCut([...rows.values()], [])).toMatchObject({
      turnItemId: 'legacy:codex:session:turn-lifecycle%3Aturn',
      reserve: true
    })
    translator.dispose()
  })
  it('pauses every session on the same account, including goals and children, without affecting another account', async () => {
    const quota = { used: 20 }
    const first = provider('account-a', quota)
    const sibling = provider('account-a', quota)
    const other = provider('account-b', { used: 20 })
    first.addChild('child')
    const sessions = new Map([
      ['first', first.session],
      ['sibling', sibling.session],
      ['other', other.session]
    ])
    const protection = new CodexQuotaProtection(sessions, {})
    await Promise.all([...sessions.keys()].map((id) => protection.prepare(id)))
    quota.used = 99
    protection.observe('first', first.session, 'account/rateLimits/updated', first.report())
    const result = await protection.prepare('first')
    await protection.prepare('sibling')
    expect(result?.rejection.kind).toBe('usageReserveReached')
    expect(first.state.running.size).toBe(0)
    expect(sibling.state.running.size).toBe(0)
    expect(first.state.goal).toBe('paused')
    expect(sibling.state.goal).toBe('paused')
    expect(other.state.running.has('root')).toBe(true)
    expect(other.state.goal).toBe('active')
  })

  it('catches a child created during interruption and closes an unresponsive provider', async () => {
    const quota = { used: 20 }
    const host = provider('account', quota)
    const protection = new CodexQuotaProtection(new Map([['session', host.session]]), {})
    await protection.prepare('session')
    let spawned = false
    host.state.beforeInterrupt = async () => {
      if (!spawned) {
        spawned = true
        host.addChild('late-child')
        protection.reconcile('session', host.session, 'turn/started')
      }
    }
    quota.used = 99
    protection.observe('session', host.session, 'account/rateLimits/updated', host.report())
    await protection.prepare('session')
    expect(host.state.running.size).toBe(0)
    expect(host.session.ended).toBe(false)

    const broken = provider('broken', { used: 99 })
    broken.state.refuseInterrupt = true
    const brokenProtection = new CodexQuotaProtection(new Map([['broken', broken.session]]), {})
    brokenProtection.observe(
      'broken',
      broken.session,
      'account/rateLimits/updated',
      broken.report()
    )
    await brokenProtection.prepare('broken')
    expect(broken.session.ended).toBe(true)
    expect(broken.state.running.size).toBe(0)
  })

  it('blocks a send before dispatch when live quota is at 1% remaining', async () => {
    const host = provider('pre-send', { used: 99 })
    const protection = new CodexQuotaProtection(new Map([['session', host.session]]), {})
    const blocked = await protection.prepare('session')
    expect(blocked?.rejection.kind).toBe('usageReserveReached')
    expect(host.state.goal).toBe('paused')
    expect(host.state.running.size).toBe(0)
  })

  it('sends turn/interrupt immediately even when a goal probe times out once', async () => {
    const quota = { used: 20 }
    const host = provider('slow-goal', quota)
    const errors: unknown[] = []
    const protection = new CodexQuotaProtection(new Map([['session', host.session]]), {
      logger: {
        warn: () => {},
        error: (_message, fields) => errors.push(fields.error)
      }
    })
    await protection.prepare('session')
    host.state.failGoalGetOnce = true
    quota.used = 99
    const startedAt = Date.now()
    protection.observe('session', host.session, 'account/rateLimits/updated', host.report())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(host.state.interruptRequestedAt).not.toBeNull()
    expect(host.state.interruptRequestedAt! - startedAt).toBeLessThan(50)
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(host.session.ended).toBe(false)
    expect(errors).toEqual([])
    expect(host.state.goal).toBe('paused')
  })

  it('hard-stops the provider with a brief close when graceful pause is unconfirmed', async () => {
    const quota = { used: 20 }
    const host = provider('hang', quota)
    const errors: unknown[] = []
    const protection = new CodexQuotaProtection(new Map([['session', host.session]]), {
      logger: {
        warn: () => {},
        error: (_message, fields) => errors.push(fields.error)
      }
    })
    await protection.prepare('session')
    host.state.hangGoalGet = true
    host.state.hangInterrupt = true
    quota.used = 99
    const startedAt = Date.now()
    protection.observe('session', host.session, 'account/rateLimits/updated', host.report())
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect(host.state.interruptRequestedAt).not.toBeNull()
    expect(host.state.forceClosedAt).not.toBeNull()
    expect(host.state.forceClosedAt! - startedAt).toBeLessThan(1_000)
    expect(host.session.ended).toBe(true)
    expect(host.state.closeOptions).toEqual({ brief: true })
    expect(errors.some((error) => String(error).includes('quota-protection pause'))).toBe(true)
  })

  it('refreshes quota between tool steps and pauses without a rate-limit notification', async () => {
    let now = Date.now()
    const quota = { used: 20 }
    const host = provider('watch', quota)
    const protection = new CodexQuotaProtection(new Map([['session', host.session]]), {
      now: () => now
    })
    await protection.prepare('session')
    quota.used = 99
    now += 5_000
    protection.reconcile('session', host.session, 'item/completed')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(host.session.quotaReserve?.reserveFailure()?.kind).toBe('usageReserveReached')
    expect(host.state.running.size).toBe(0)
    expect(host.session.ended).toBe(false)
    protection.reconcile('session', host.session, 'turn/completed')
  })

  it('never pauses an API route or automatically reactivates a goal after quota recovery', async () => {
    const quota = { used: 99 }
    const official = provider('official', quota)
    const api = provider('official', quota)
    api.session.authentication = 'api'
    const protection = new CodexQuotaProtection(
      new Map([
        ['official', official.session],
        ['api', api.session]
      ]),
      {}
    )
    await protection.prepare('official')
    await protection.prepare('official')
    expect(official.state.goal).toBe('paused')
    expect(api.state.goal).toBe('active')
    expect(api.state.running.has('root')).toBe(true)
    quota.used = 0
    expect(await protection.prepare('official')).toBeNull()
    expect(official.state.goal).toBe('paused')
    expect(official.state.running.size).toBe(0)
  })

  it('blocks a fresh bot session on the same official account using remembered or cached 1% quota even when live RPC fails', async () => {
    let now = 1_700_000_000_000
    const first = provider('account-bot', { used: 99 })
    const sessions = new Map([['first', first.session]])
    const protection = new CodexQuotaProtection(sessions, { now: () => now })
    await protection.prepare('first')
    first.session.ended = true
    sessions.delete('first')

    const botFromMemory = provider('account-bot', { used: 99 })
    botFromMemory.session.connection.request = async () => {
      throw new Error('slow or unavailable live quota rpc')
    }
    sessions.set('bot-memory', botFromMemory.session)
    const remembered = await protection.prepare('bot-memory')
    expect(remembered?.rejection.kind).toBe('usageReserveReached')

    const cachedSnapshot = codexQuotaSnapshotFromRateLimits({
      provider: 'codex',
      status: 'ok',
      updatedAt: now,
      session: {
        usedPercent: 99,
        windowMinutes: 300,
        resetsAt: now + 3_600_000,
        resetDescription: null
      },
      weekly: null,
      monthly: null,
      buckets: [],
      extraUsage: null,
      error: null
    })
    const botFromCache = provider('account-cached', { used: 10 })
    const live = { fail: true }
    const origRequest = botFromCache.session.connection.request
    botFromCache.session.connection.request = async (method, params, options) => {
      if (live.fail) {
        throw new Error('rpc timeout')
      }
      return origRequest(method, params, options)
    }
    const cachedProtection = new CodexQuotaProtection(
      new Map([['bot-cache', botFromCache.session]]),
      {
        now: () => now,
        readCachedQuotaSnapshot: () => cachedSnapshot
      }
    )
    expect((await cachedProtection.prepare('bot-cache'))?.rejection.kind).toBe(
      'usageReserveReached'
    )

    // Once live RPC confirms quota recovered, a stale cached reading must not re-lock the session.
    now += 10_000
    live.fail = false
    expect(await cachedProtection.prepare('bot-cache')).toBeNull()
    expect(await cachedProtection.prepare('bot-cache')).toBeNull()
  })
})

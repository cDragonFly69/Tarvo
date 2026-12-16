import { describe, expect, it } from 'vitest'
import { CodexQuotaReserve, codexQuotaReserveLimit } from './codex-quota-reserve'
import { quotaReserveReached } from '../../../../shared/agent-usage/rate-limits/quota-reserve-threshold'
import { checkDispatchAuthority } from '../turns/codex-structured-dispatch-authority'
import { createCodexDispatchEchoes } from '../turns/codex-structured-dispatch-echo'
import type { CodexTurnHost } from '../turns/codex-structured-turn-contract'
import { StructuredAgentSessionInputNotAdmitted } from '../../../native-chat/agent-session-wire/delivery/structured-agent-session-input-admission'

const NOW = 1_800_000_000_000
const window = (usedPercent: number, windowDurationMins: number, resetsAt = NOW / 1000 + 60) => ({
  usedPercent,
  windowDurationMins,
  resetsAt
})
const report = (session: number, weekly: number) => ({
  rateLimits: {
    primary: window(session, 300),
    secondary: window(weekly, 10080)
  }
})

function harness() {
  const state = { now: NOW, account: 'chatgpt', report: report(20, 30) }
  let read: () => Promise<unknown> = async () => state.report
  const reserve = new CodexQuotaReserve({
    now: () => state.now,
    changed: () => {},
    request: async (method) => {
      if (method === 'account/read') {
        return { account: { type: state.account } }
      }
      if (method === 'account/rateLimits/read') {
        return read()
      }
      throw new Error(`Unexpected request ${method}`)
    }
  })
  return {
    reserve,
    state,
    setRead: (next: typeof read) => {
      read = next
    }
  }
}

describe('Codex subscription reserve', () => {
  it('protects either 5-hour or weekly window at remaining 1% or less, including swapped windows', () => {
    expect(quotaReserveReached(98.99)).toBe(false)
    expect(quotaReserveReached(99)).toBe(true)
    expect(quotaReserveReached(99.5)).toBe(true)
    expect(quotaReserveReached(100)).toBe(true)
    expect(quotaReserveReached(101)).toBe(true)
    expect(quotaReserveReached(Number.NaN)).toBe(false)
    expect(codexQuotaReserveLimit(report(98.99, 98).rateLimits, NOW)).toBeNull()
    expect(codexQuotaReserveLimit(report(99, 98).rateLimits, NOW)).toEqual({
      window: 'session',
      resetsAt: NOW + 60000
    })
    expect(codexQuotaReserveLimit(report(99.5, 0).rateLimits, NOW)).toEqual({
      window: 'session',
      resetsAt: NOW + 60000
    })
    expect(codexQuotaReserveLimit(report(0, 99).rateLimits, NOW)).toEqual({
      window: 'weekly',
      resetsAt: NOW + 60000
    })
    expect(codexQuotaReserveLimit(report(0, 100).rateLimits, NOW)).toEqual({
      window: 'weekly',
      resetsAt: NOW + 60000
    })
    expect(
      codexQuotaReserveLimit({ primary: window(100, 10080), secondary: window(0, 300) }, NOW)
        ?.window
    ).toBe('weekly')
    expect(
      codexQuotaReserveLimit(
        { primary: window(99, 300), secondary: window(101, 10080, NOW / 1000 + 120) },
        NOW
      )
    ).toEqual({ resetsAt: NOW + 120000 })
    expect(codexQuotaReserveLimit({ primary: window(100, 43200) }, NOW)).toBeNull()
    expect(
      codexQuotaReserveLimit({ primary: { usedPercent: 99 }, planType: 'free' }, NOW)
    ).toBeNull()
  })

  it('retains a low window through partial and model-specific notifications', async () => {
    const { reserve } = harness()
    await reserve.prepare()
    reserve.observe(report(99, 20))
    reserve.observe({ rateLimits: { secondary: { usedPercent: 0 } } })
    reserve.observe({ rateLimits: { limitId: 'codex-model-only', primary: window(0, 300) } })
    reserve.observe({ rateLimits: { primary: null, secondary: null } })
    expect(reserve.failure()?.kind).toBe('usageReserveReached')
    reserve.observe({ rateLimits: { primary: { usedPercent: 98 } } })
    expect(reserve.failure()).toBeNull()
  })

  it('never unlocks by the clock alone or an invalid reading; requires fresh quota', async () => {
    const { reserve, state, setRead } = harness()
    state.report = report(99, 40)
    await reserve.prepare()
    state.now += 61000
    await expect(reserve.prepare()).rejects.toThrow('expired')
    expect(reserve.failure()?.kind).toBe('usageReserveReached')
    setRead(async () => ({ rateLimits: { primary: { usedPercent: '0' } } }))
    await expect(reserve.prepare()).rejects.toThrow('valid account quota')
    expect(reserve.failure()?.kind).toBe('usageReserveReached')
    setRead(async () => ({ rateLimits: { primary: null, secondary: null } }))
    await expect(reserve.prepare()).rejects.toThrow('valid account quota')
    expect(reserve.failure()?.kind).toBe('usageReserveReached')
    setRead(async () => ({
      rateLimits: {
        primary: window(0, 300, state.now / 1000 + 18000),
        secondary: window(40, 10080, state.now / 1000 + 600000)
      }
    }))
    await reserve.prepare()
    expect(reserve.failure()).toBeNull()
  })

  it('re-reads fresh quota during an active turn without waiting for a notification', async () => {
    const { reserve, state } = harness()
    await reserve.prepare()
    expect(reserve.failure()).toBeNull()
    state.report = report(99, 0)
    state.now += 1_000
    await reserve.checkNow(2_000)
    expect(reserve.failure()).toBeNull()
    state.now += 1_000
    await reserve.checkNow(2_000)
    expect(reserve.failure()?.kind).toBe('usageReserveReached')
  })

  it('a newer low notification beats an older in-flight account read', async () => {
    const { reserve, setRead } = harness()
    const pending = Promise.withResolvers<unknown>()
    const started = Promise.withResolvers<void>()
    setRead(() => {
      started.resolve()
      return pending.promise
    })
    const prepared = reserve.prepare()
    await started.promise
    reserve.observe(report(99, 0))
    pending.resolve(report(0, 0))
    await prepared
    expect(reserve.failure()?.kind).toBe('usageReserveReached')
  })

  it('account invalidation fences old reads and API authentication never consumes subscription quota', async () => {
    const { reserve, state, setRead } = harness()
    state.account = 'apiKey'
    await reserve.prepare()
    reserve.observe(report(100, 100))
    expect(reserve.failure()).toBeNull()
    state.account = 'chatgpt'
    reserve.invalidateAccount()
    expect(reserve.failure()?.kind).toBe('usageCheckFailed')
    const pending = Promise.withResolvers<unknown>()
    const started = Promise.withResolvers<void>()
    setRead(() => {
      started.resolve()
      return pending.promise
    })
    const prepared = reserve.prepare()
    await started.promise
    reserve.invalidateAccount()
    pending.resolve(report(0, 0))
    await prepared
    expect(reserve.failure()).toBeNull()
  })

  it('rechecks an account notification during account/read without requiring manual refresh', async () => {
    let reads = 0
    const reserve = new CodexQuotaReserve({
      now: () => NOW,
      changed: () => {},
      request: async (method) => {
        if (method === 'account/read') {
          if (reads++ === 0) {
            reserve.invalidateAccount()
          }
          return { account: { type: 'chatgpt' } }
        }
        return report(0, 0)
      }
    })
    await reserve.prepare()
    expect(reads).toBe(2)
    expect(reserve.failure()).toBeNull()
  })

  it('the final dispatch boundary refuses a previously prepared send without claiming delivery', async () => {
    const { reserve } = harness()
    await reserve.prepare()
    const echoes = createCodexDispatchEchoes()
    echoes.arm('queued', NOW)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: authority reads only reserve and dispatch echoes before rejecting.
    const host = { quotaReserve: reserve, dispatchEchoes: echoes } as CodexTurnHost
    reserve.observe(report(0, 99))
    let caught: unknown
    try {
      checkDispatchAuthority(host, 'queued')
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StructuredAgentSessionInputNotAdmitted)
    if (!(caught instanceof StructuredAgentSessionInputNotAdmitted)) {
      throw caught
    }
    expect(caught.outcome?.rejection).toMatchObject({
      kind: 'usageReserveReached',
      neverReachedAgent: true
    })
    expect(echoes.heldSends().has('queued')).toBe(false)
  })

  it('never blocks dispatch on usageCheckFailed and clears failure via observeAccountUsage', async () => {
    const { reserve, state, setRead } = harness()
    setRead(async () => {
      throw new Error('rate limits rpc timed out')
    })
    await expect(reserve.prepare()).rejects.toThrow('timed out')
    expect(reserve.failure()?.kind).toBe('usageCheckFailed')
    expect(reserve.reserveFailure()).toBeNull()
    expect(reserve.shouldWaitForPrepare()).toBe(false)

    const echoes = createCodexDispatchEchoes()
    echoes.arm('queued', NOW)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: authority reads only reserve and dispatch echoes before rejecting.
    const host = { quotaReserve: reserve, dispatchEchoes: echoes } as CodexTurnHost
    expect(() => checkDispatchAuthority(host, 'queued')).not.toThrow()
    expect(echoes.heldSends().has('queued')).toBe(true)

    // Manual usage refresh restores account subscription and clears checkFailed even after invalidation.
    reserve.invalidateAccount()
    expect(reserve.failure()?.kind).toBe('usageCheckFailed')
    expect(reserve.observeAccountUsage({ type: 'chatgpt' }, report(10, 20))).toBe(true)
    expect(reserve.failure()).toBeNull()

    // Within failure cooldown, prepare skips redundant RPCs without throwing.
    setRead(async () => {
      throw new Error('temporary network blip')
    })
    state.now += 200_000
    await expect(reserve.prepare()).rejects.toThrow('temporary network blip')
    let calls = 0
    setRead(async () => {
      calls += 1
      return report(10, 20)
    })
    await reserve.prepare()
    expect(calls).toBe(0)
    state.now += 31_000
    await reserve.prepare()
    expect(calls).toBe(1)
    expect(reserve.failure()).toBeNull()
  })
})

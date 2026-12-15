import { describe, expect, it } from 'vitest'
import { resolveWorkerStartCcSwitchRoute } from './worker-start-cc-switch-route'
import { WorkerStartParams } from '../rpc-contract/orchestration/orchestration-worker-start-params'

const API_PROVIDER = `ccs-${'a'.repeat(64)}`

describe('resolveWorkerStartCcSwitchRoute', () => {
  it('returns no route when no provider or account was selected', () => {
    expect(resolveWorkerStartCcSwitchRoute({ agent: 'codex', model: 'gpt-5.5' })).toBeUndefined()
  })

  it('builds a route for a subscription account and checks its separate account id', () => {
    expect(
      resolveWorkerStartCcSwitchRoute({
        agent: 'codex',
        model: 'gpt-5.5',
        effort: 'high',
        providerId: 'account:work',
        accountId: 'work'
      })
    ).toEqual({
      app: 'codex',
      providerId: 'account:work',
      model: 'gpt-5.5',
      effort: 'high'
    })
    expect(() =>
      resolveWorkerStartCcSwitchRoute({
        agent: 'codex',
        model: 'gpt-5.5',
        providerId: 'account:work',
        accountId: 'other'
      })
    ).toThrow(/does not match/)
  })

  it('supports API providers and antigravity gateway accounts', () => {
    expect(
      resolveWorkerStartCcSwitchRoute({
        agent: 'claude',
        model: 'claude-sonnet-4-6',
        providerId: API_PROVIDER
      })
    ).toEqual({ app: 'claude', providerId: API_PROVIDER, model: 'claude-sonnet-4-6' })
    expect(
      resolveWorkerStartCcSwitchRoute({
        agent: 'antigravity',
        model: 'gemini-4-neon',
        providerId: 'antigravity-account:google-1',
        accountId: 'google-1'
      })
    ).toEqual({
      app: 'antigravity',
      providerId: 'antigravity-account:google-1',
      model: 'gemini-4-neon'
    })
  })

  it('rejects unsafe or inconsistent route inputs', () => {
    expect(() =>
      resolveWorkerStartCcSwitchRoute({
        agent: 'codex',
        model: 'gpt-5.5',
        providerId: 'account:work',
        accountId: 'work;rm'
      })
    ).toThrow(/--account-id/)
    expect(() =>
      resolveWorkerStartCcSwitchRoute({
        agent: 'grok',
        model: 'grok-4',
        providerId: API_PROVIDER
      })
    ).toThrow(/CC Switch agent/)
    expect(() =>
      resolveWorkerStartCcSwitchRoute({ agent: 'codex', providerId: API_PROVIDER })
    ).toThrow(/requires --model/)
    expect(() =>
      resolveWorkerStartCcSwitchRoute({ agent: 'codex', model: 'gpt-5.5', providerId: 'bad id' })
    ).toThrow(/Invalid --provider-id/)
    expect(() =>
      resolveWorkerStartCcSwitchRoute({ agent: 'codex', model: 'gpt-5.5', accountId: 'work' })
    ).toThrow(/requires --provider-id/)
  })
})

describe('WorkerStartParams provider/account fields', () => {
  const base = {
    from: 'term_coord',
    task: 'task_abc',
    worktree: 'id:wt-1',
    agent: 'codex',
    model: 'gpt-5.5',
    providerId: 'account:work',
    accountId: 'work'
  }

  it('accepts a valid provider and account route', () => {
    expect(WorkerStartParams.safeParse(base).success).toBe(true)
  })

  it('refuses provider/account combinations that cannot route', () => {
    expect(
      WorkerStartParams.safeParse({ ...base, model: undefined, providerId: API_PROVIDER }).success
    ).toBe(false)
    expect(
      WorkerStartParams.safeParse({ ...base, providerId: undefined, accountId: 'work' }).success
    ).toBe(false)
    expect(WorkerStartParams.safeParse({ ...base, providerId: 'bad id' }).success).toBe(false)
    expect(WorkerStartParams.safeParse({ ...base, accountId: 'work;rm' }).success).toBe(false)
  })
})

import { expect, it } from 'vitest'
import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import { workerMentionDetail } from './use-bot-worker-mentions'

it('keeps a compact worker route and only shows measured quota, including zero', () => {
  const row = {
    dispatchId: 'ctx_123abc',
    sessionId: 'one',
    title: 'title',
    agent: 'codex' as const,
    providerLabel: 'xsj-1000',
    model: 'gpt-6.3-astra',
    effort: 'max'
  }
  const rateLimits = createEmptyRateLimitState()
  const reading = (usedPercent: number) => ({
    provider: 'codex' as const,
    weekly: null,
    updatedAt: 1,
    error: null,
    status: 'ok' as const,
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null }
  })
  const usage = {
    rateLimits: {
      ...rateLimits,
      codex: reading(100),
      inactiveCodexAccounts: [
        { accountId: 'example', rateLimits: reading(25), updatedAt: 1, isFetching: false }
      ]
    }
  }
  const api = {
    id: 'ccs-api',
    name: row.providerLabel,
    current: true,
    models: [],
    authentication: 'api' as const
  }
  expect(workerMentionDetail({ ...row, providerId: api.id }, [api], usage)).toBe(
    'xsj-1000 · gpt-6.3-astra · max'
  )
  const official = { ...row, providerId: 'account:example', providerLabel: 'dev@example.com' }
  expect(workerMentionDetail(official, [], usage)).toBe(
    'dev@example.com · gpt-6.3-astra · max · 75%'
  )
  expect(workerMentionDetail({ ...official, providerId: 'account:system' }, [], usage)).toBe(
    'dev@example.com · gpt-6.3-astra · max · 0%'
  )
  expect(
    workerMentionDetail({ ...official, providerId: 'antigravity-account:other' }, [], usage)
  ).toBe('dev@example.com · gpt-6.3-astra · max')
})

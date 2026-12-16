import { expect, it } from 'vitest'
import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import { buildBotWorkerMentionOptions, workerMentionDetail } from './use-bot-worker-mentions'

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

it('deduplicates worker mentions by effective route (keeping latest) and uses readable names', () => {
  const options = buildBotWorkerMentionOptions(
    [
      {
        dispatchId: 'ctx_be90a1newest',
        sessionId: 's-new',
        title: 'Latest Kernex task',
        agent: 'claude',
        providerId: 'ccs-kernex',
        providerLabel: 'Kernex',
        model: 'deepseek-flash',
        effort: 'high',
        status: 'working'
      },
      {
        dispatchId: 'ctx_e85f75older',
        sessionId: 's-old',
        title: 'Older duplicate Kernex task',
        agent: 'claude',
        providerId: 'ccs-kernex',
        providerLabel: 'Kernex',
        model: 'deepseek-flash',
        effort: 'high',
        status: 'closed'
      },
      {
        dispatchId: 'ctx_99aa11gemini',
        sessionId: 's-gemini',
        title: 'Check Gemini layout',
        agent: 'antigravity',
        providerId: 'antigravity-account:main',
        providerLabel: 'dragonfly04512@gmail.com',
        model: 'gemini-4-neon',
        status: 'idle'
      }
    ],
    {},
    { rateLimits: null, settings: null }
  )

  expect(options).toHaveLength(2)
  expect(options[0]).toMatchObject({
    name: 'Kernex · deepseek-flash (high)',
    key: '[Worker: Kernex · deepseek-flash (high)](worker:ctx_be90a1newest)',
    note: 'Latest Kernex task',
    status: 'working'
  })
  expect(options[1]).toMatchObject({
    name: 'dragonfly04512 · gemini-4-neon',
    key: '[Worker: dragonfly04512 · gemini-4-neon](worker:ctx_99aa11gemini)',
    note: 'Check Gemini layout',
    status: 'idle'
  })
})

it('shows configuration, measured quota, and live status on deduped worker options', () => {
  const reading = {
    provider: 'codex' as const,
    status: 'ok' as const,
    weekly: null,
    updatedAt: 1,
    error: null,
    session: { usedPercent: 25, windowMinutes: 300, resetsAt: null, resetDescription: null }
  }
  const options = buildBotWorkerMentionOptions(
    [
      {
        dispatchId: 'ctx_quota123456',
        sessionId: 's-quota',
        title: 'Review release checklist',
        agent: 'codex',
        providerId: 'account:example',
        providerLabel: 'xsj-1000',
        model: 'gpt-6.3-astra',
        effort: 'max',
        status: 'working'
      }
    ],
    {},
    {
      rateLimits: {
        ...createEmptyRateLimitState(),
        inactiveCodexAccounts: [
          { accountId: 'example', rateLimits: reading, updatedAt: 1, isFetching: false }
        ]
      },
      settings: null
    }
  )
  expect(options).toEqual([
    expect.objectContaining({
      name: 'xsj-1000 · gpt-6.3-astra (max)',
      status: 'working',
      note: '75% · Review release checklist',
      detail: 'xsj-1000 · gpt-6.3-astra · max · 75% · Review release checklist'
    })
  ])
})

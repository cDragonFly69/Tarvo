import { describe, expect, it } from 'vitest'
import type { UsageLogEntry } from './usage-log-types'
import { buildUsageBillingContext, classifyUsageBilling } from './usage-billing-classification'
import {
  buildUsageBillingBreakdown,
  resolveUsageBillingTimeWindow
} from './usage-billing-breakdown'

const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime()

function at(day: number, hour = 10, month = 11): string {
  return new Date(2026, month, day, hour, 0, 0).toISOString()
}

function entry(overrides: Partial<UsageLogEntry> & Pick<UsageLogEntry, 'id'>): UsageLogEntry {
  return {
    provider: 'codex',
    sessionId: 'session-1',
    timestamp: at(21),
    model: 'gpt-6',
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    costUsd: null,
    ...overrides
  }
}

const ENTRIES: UsageLogEntry[] = [
  entry({
    id: 'codex-today',
    provider: 'codex',
    timestamp: at(21, 10),
    account: 'system',
    model: 'gpt-6',
    inputTokens: 100,
    outputTokens: 50,
    cachedInputTokens: 40,
    cacheWriteTokens: 10,
    totalTokens: 200
  }),
  entry({
    id: 'antigravity-today',
    provider: 'antigravity',
    timestamp: at(21, 11),
    source: 'antigravity-cli',
    account: 'linb95670@gmail.com',
    model: 'gemini-4',
    inputTokens: 50,
    outputTokens: 25,
    cachedInputTokens: 25,
    totalTokens: 100
  }),
  entry({
    id: 'kernex-today',
    provider: 'claude',
    timestamp: at(21, 12),
    source: 'Kernex DeepSeek API',
    model: 'deepseek-chat',
    inputTokens: 200,
    outputTokens: 100,
    cachedInputTokens: 100,
    totalTokens: 400,
    costUsd: 1.5
  }),
  entry({
    id: 'bitwise-3d',
    provider: 'claude',
    timestamp: at(18, 9),
    source: 'BitwisePlus API',
    model: 'claude-sonnet-4',
    inputTokens: 100,
    outputTokens: 50,
    cachedInputTokens: 50,
    totalTokens: 200,
    costUsd: 0.5
  }),
  entry({
    id: 'codex-10d',
    provider: 'codex',
    timestamp: at(11, 9),
    account: 'system',
    model: 'gpt-6',
    inputTokens: 300,
    outputTokens: 100,
    cachedInputTokens: 100,
    totalTokens: 500
  }),
  entry({
    id: 'codex-old',
    provider: 'codex',
    timestamp: at(21, 9, 9),
    account: 'system',
    totalTokens: 999
  }),
  entry({
    id: 'muse-unreported',
    provider: 'muse',
    timestamp: at(21, 13),
    model: 'muse-1',
    inputTokens: null,
    outputTokens: null,
    cachedInputTokens: null,
    cacheWriteTokens: null,
    totalTokens: null,
    costUsd: null
  })
]

describe('usage billing classification', () => {
  it('honors explicit billing, configured maps, API signals, subscription signals, and provider defaults', () => {
    expect(
      classifyUsageBilling(entry({ id: 'explicit', billing: 'api', source: 'OAuth personal' }))
    ).toBe('api')
    const context = {
      providers: {
        codex: { billing: 'api' as const, label: 'Kernex DeepSeek API' },
        antigravity: { billing: 'subscription' as const, account: 'linb95670@gmail.com' }
      },
      sources: { 'My Relay': 'api' as const },
      accounts: { 'work@example.com': 'subscription' as const }
    }
    expect(classifyUsageBilling(entry({ id: 'mapped-source', source: 'my relay' }), context)).toBe(
      'api'
    )
    expect(
      classifyUsageBilling(entry({ id: 'mapped-account', account: 'Work@Example.com' }), context)
    ).toBe('subscription')
    expect(
      classifyUsageBilling(entry({ id: 'api-name', source: 'BitwisePlus API' }), context)
    ).toBe('api')
    expect(classifyUsageBilling(entry({ id: 'api-host', source: 'bitwiseplus.cc' }), context)).toBe(
      'api'
    )
    expect(
      classifyUsageBilling(
        entry({ id: 'oauth', provider: 'claude', source: 'OAuth official' }),
        context
      )
    ).toBe('subscription')
    expect(
      classifyUsageBilling(
        entry({ id: 'agnostic', provider: 'codex', source: null, account: null }),
        context
      )
    ).toBe('api')
    expect(classifyUsageBilling(entry({ id: 'default-codex', source: null, account: null }))).toBe(
      'subscription'
    )
    expect(classifyUsageBilling(entry({ id: 'default-anty', provider: 'antigravity' }))).toBe(
      'subscription'
    )
    expect(classifyUsageBilling(entry({ id: 'default-opencode', provider: 'opencode' }))).toBe(
      'api'
    )
  })

  it('builds context from CC Switch providers and subscription accounts', () => {
    const context = buildUsageBillingContext([
      {
        app: 'codex',
        providers: [
          {
            id: 'account:system',
            name: 'system',
            authentication: 'official',
            subscription: true,
            current: true
          }
        ]
      },
      {
        app: 'claude',
        providers: [
          { id: 'ccs-abc', name: 'Kernex DeepSeek API', authentication: 'api', current: true }
        ]
      },
      {
        app: 'antigravity',
        providers: [],
        currentAccount: 'linb95670@gmail.com'
      }
    ])
    expect(
      classifyUsageBilling(entry({ id: 'codex', provider: 'codex', account: null }), context)
    ).toBe('subscription')
    expect(
      classifyUsageBilling(
        entry({ id: 'claude', provider: 'claude', source: null, account: null }),
        context
      )
    ).toBe('api')
    expect(
      classifyUsageBilling(
        entry({ id: 'claude-name', provider: 'claude', source: 'Kernex DeepSeek API' }),
        context
      )
    ).toBe('api')
    expect(
      classifyUsageBilling(
        entry({ id: 'agy', provider: 'antigravity', source: 'Tavro', account: null }),
        context
      )
    ).toBe('subscription')
    expect(
      buildUsageBillingBreakdown(
        [entry({ id: 'agy', provider: 'antigravity', source: 'Tavro', totalTokens: 10 })],
        { range: 'today', source: 'all', provider: 'all', now: NOW },
        context
      ).groups[0]?.rows[0]
    ).toMatchObject({ label: 'Antigravity', detail: 'linb95670@gmail.com' })
  })
})

describe('usage billing time windows', () => {
  it('resolves today, 7d, month, and inclusive custom ranges in local time', () => {
    const today = resolveUsageBillingTimeWindow({ range: 'today', now: NOW })
    expect(today).toMatchObject({ startDay: '2026-12-21', endDay: '2026-12-21' })
    expect(today.days).toEqual(['2026-12-21'])
    const week = resolveUsageBillingTimeWindow({ range: '7d', now: NOW })
    expect(week.startDay).toBe('2026-12-15')
    expect(week.endDay).toBe('2026-12-21')
    expect(week.days).toHaveLength(7)
    const month = resolveUsageBillingTimeWindow({ range: 'month', now: NOW })
    expect(month.startDay).toBe('2026-12-01')
    expect(month.days).toHaveLength(21)
    const custom = resolveUsageBillingTimeWindow({
      range: 'custom',
      customStart: '2026-12-10',
      customEnd: '2026-12-12',
      now: NOW
    })
    expect(custom.days).toEqual(['2026-12-10', '2026-12-11', '2026-12-12'])
    const swapped = resolveUsageBillingTimeWindow({
      range: 'custom',
      customStart: '2026-12-12',
      customEnd: '2026-12-10',
      now: NOW
    })
    expect(swapped.days).toEqual(custom.days)
  })
})

describe('usage billing breakdown aggregation', () => {
  it('filters by range, billing source, and provider together while preserving unreported records', () => {
    const month = buildUsageBillingBreakdown(ENTRIES, {
      range: 'month',
      source: 'all',
      provider: 'all',
      now: NOW
    })
    expect(month.summary).toEqual({
      totalTokens: 1400,
      inputTokens: 750,
      outputTokens: 325,
      cachedTokens: 325,
      subscriptionTokens: 800,
      subscriptionShare: 800 / 1400,
      subscriptionCostUsd: null,
      apiTokens: 600,
      apiShare: 600 / 1400,
      apiCostUsd: 2,
      apiHasUnpricedUsage: false,
      records: 6
    })
    expect(month.groups.map((group) => group.billing)).toEqual(['subscription', 'api'])
    const subscriptionRows = month.groups[0]!.rows
    expect(subscriptionRows.map((row) => [row.label, row.detail, row.totalTokens])).toEqual([
      ['Codex Plus', 'system', 700],
      ['Antigravity', 'linb95670@gmail.com', 100],
      ['Muse Code', null, 0]
    ])
    expect(subscriptionRows[0]).toMatchObject({
      inputTokens: 400,
      outputTokens: 150,
      cachedTokens: 150,
      share: 700 / 1400,
      records: 2
    })
    const apiRows = month.groups[1]!.rows
    expect(apiRows.map((row) => [row.label, row.totalTokens, row.costUsd])).toEqual([
      ['Kernex DeepSeek API', 400, 1.5],
      ['BitwisePlus API', 200, 0.5]
    ])
    expect(apiRows[0]).toMatchObject({ share: 400 / 1400, records: 1 })
    expect(month.recent.map((record) => record.id)).toEqual([
      'muse-unreported',
      'kernex-today',
      'antigravity-today',
      'codex-today',
      'bitwise-3d',
      'codex-10d'
    ])
    expect(month.daily.find((point) => point.day === '2026-12-21')).toEqual({
      day: '2026-12-21',
      subscriptionTokens: 300,
      apiTokens: 400,
      totalTokens: 700
    })
    expect(month.daily.find((point) => point.day === '2026-12-18')).toEqual({
      day: '2026-12-18',
      subscriptionTokens: 0,
      apiTokens: 200,
      totalTokens: 200
    })
    expect(month.daily.find((point) => point.day === '2026-12-11')).toEqual({
      day: '2026-12-11',
      subscriptionTokens: 500,
      apiTokens: 0,
      totalTokens: 500
    })

    const today = buildUsageBillingBreakdown(ENTRIES, {
      range: 'today',
      source: 'all',
      provider: 'all',
      now: NOW
    })
    expect(today.summary.totalTokens).toBe(700)
    expect(today.summary.subscriptionTokens).toBe(300)
    expect(today.summary.apiTokens).toBe(400)
    const week = buildUsageBillingBreakdown(ENTRIES, {
      range: '7d',
      source: 'all',
      provider: 'all',
      now: NOW
    })
    expect(week.summary.totalTokens).toBe(900)
    const custom = buildUsageBillingBreakdown(ENTRIES, {
      range: 'custom',
      source: 'api',
      provider: 'all',
      customStart: '2026-12-18',
      customEnd: '2026-12-18',
      now: NOW
    })
    expect(custom.summary).toMatchObject({
      totalTokens: 200,
      apiTokens: 200,
      subscriptionTokens: 0
    })
    expect(custom.recent.map((record) => record.id)).toEqual(['bitwise-3d'])

    const bitwiseOption = month.providerOptions.find(
      (option) => option.label === 'BitwisePlus API'
    )!
    const byProvider = buildUsageBillingBreakdown(ENTRIES, {
      range: 'month',
      source: 'all',
      provider: bitwiseOption.key,
      now: NOW
    })
    expect(byProvider.summary.totalTokens).toBe(200)
    expect(byProvider.groups[0]!.rows).toEqual([])
    expect(byProvider.groups[1]!.rows).toHaveLength(1)
    const conflicting = buildUsageBillingBreakdown(ENTRIES, {
      range: 'month',
      source: 'subscription',
      provider: bitwiseOption.key,
      now: NOW
    })
    expect(conflicting.summary).toMatchObject({ totalTokens: 0, records: 0 })
    expect(conflicting.recent).toEqual([])
    expect(conflicting.providerOptions.map((option) => option.label)).toContain('Codex Plus')
  })

  it('marks API totals with unpriced records without inventing a cost', () => {
    const model = buildUsageBillingBreakdown(
      [
        entry({
          id: 'unpriced-api',
          provider: 'opencode',
          timestamp: at(21),
          source: 'Custom Relay',
          totalTokens: 50
        })
      ],
      { range: 'today', source: 'api', provider: 'all', now: NOW }
    )
    expect(model.summary.apiTokens).toBe(50)
    expect(model.summary.apiCostUsd).toBeNull()
    expect(model.summary.apiHasUnpricedUsage).toBe(true)
    expect(model.groups[1]!.rows[0]).toMatchObject({
      label: 'Custom Relay',
      totalTokens: 50,
      costUsd: null,
      hasUnpricedUsage: true
    })
  })
})

import { describe, expect, it } from 'vitest'
import type { UsageLogEntry } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { buildUsageBillingContext } from '../../../../../shared/agent-usage/analytics/usage-billing-classification'
import type { Translate } from '@/i18n/use-translate'
import { rateLimitsToUsageLimitGroups } from '../t3-code/usage-limits'
import type { UsageOverviewModel } from '../usage-overview-types'
import { buildKettuUsageViewModel } from './kettu-usage-model'

const NOW = new Date(2026, 11, 30, 14, 30, 0).getTime()

function emptyOverview(): UsageOverviewModel {
  return {
    providers: [],
    enabledProviderCount: 0,
    dataProviderCount: 0,
    hasAnyEnabledProvider: true,
    hasAnyData: false,
    totalTokens: 0,
    newInputTokens: 0,
    outputTokens: 0,
    cacheWriteTokens: 0,
    cacheTokens: 0,
    sessions: 0,
    estimatedCostUsd: null,
    hasPartialCost: false,
    daily: [],
    lastUpdatedAt: NOW
  }
}

function makeLogEntries(): UsageLogEntry[] {
  return [
    {
      id: 'sub-1',
      provider: 'claude',
      sessionId: 's1',
      timestamp: new Date(2026, 11, 30, 10, 15, 0).toISOString(),
      model: 'claude-sonnet-4-6',
      account: 'alice@example.com',
      billing: 'subscription',
      inputTokens: 1000,
      outputTokens: 500,
      cachedInputTokens: 2500,
      cacheWriteTokens: 0,
      totalTokens: 4000,
      costUsd: 0.12
    },
    {
      id: 'sub-2',
      provider: 'codex',
      sessionId: 's2',
      timestamp: new Date(2026, 11, 29, 11, 0, 0).toISOString(),
      model: 'gpt-5.3-codex',
      account: 'team-work@example.com',
      billing: 'subscription',
      inputTokens: 2000,
      outputTokens: 1000,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 3000,
      costUsd: 0.09
    },
    {
      id: 'api-1',
      provider: 'opencode',
      sessionId: 's3',
      timestamp: new Date(2026, 11, 30, 11, 30, 0).toISOString(),
      model: 'deepseek-v3',
      source: 'DeepSeek API',
      billing: 'api',
      inputTokens: 5000,
      outputTokens: 2000,
      cachedInputTokens: 3000,
      cacheWriteTokens: 0,
      totalTokens: 10000,
      costUsd: 0.05
    },
    {
      id: 'api-2',
      provider: 'claude',
      sessionId: 's4',
      timestamp: new Date(2026, 11, 28, 12, 0, 0).toISOString(),
      model: 'claude-opus-4-6',
      source: 'OpenRouter Relay',
      billing: 'api',
      inputTokens: 3000,
      outputTokens: 1000,
      cachedInputTokens: 1000,
      cacheWriteTokens: 0,
      totalTokens: 5000,
      costUsd: 0.35
    }
  ]
}

describe('buildKettuUsageViewModel', () => {
  const billingContext = buildUsageBillingContext([
    {
      app: 'claude',
      providers: [
        {
          id: 'account:alice',
          name: 'alice@example.com',
          authentication: 'official',
          current: true
        },
        { id: 'ccs-or', name: 'OpenRouter Relay', authentication: 'api', current: false }
      ]
    },
    {
      app: 'opencode',
      providers: [{ id: 'ccs-ds', name: 'DeepSeek API', authentication: 'api', current: true }]
    }
  ])

  it('aggregates all sources, separates subscription vs API totals, and computes heatmap + time-of-day', () => {
    const model = buildKettuUsageViewModel({
      overview: emptyOverview(),
      modelRows: [],
      hourly: [],
      logRows: makeLogEntries(),
      billingContext,
      filters: {
        range: '30d',
        billingSource: 'all',
        billingEntityKey: 'all',
        agent: 'all',
        model: null,
        scope: 'all',
        customStart: '2026-12-01',
        customEnd: '2026-12-30'
      },
      now: NOW
    })

    expect(model.kpis.tokens).toBe(22000)
    expect(model.kpis.requests).toBe(4)
    expect(model.kpis.cost).toBeCloseTo(0.61, 4)
    expect(model.billing.summary.subscriptionTokens).toBe(7000)
    expect(model.billing.summary.apiTokens).toBe(15000)
    expect(model.heroTile.todayTokens).toBe(14000)
    expect(model.heatmap.activeDays).toBe(3)
    expect(model.heatmap.currentStreak).toBe(3)
    expect(model.timeOfDay.peakHour).toBe(11)
    expect(model.breakdown.billing.length).toBe(4)
  })

  it('filters all KPIs, trends, and breakdowns strictly to subscription accounts or a specific API channel', () => {
    const logRows = makeLogEntries()
    const base = buildKettuUsageViewModel({
      overview: emptyOverview(),
      modelRows: [],
      hourly: [],
      logRows,
      billingContext,
      filters: {
        range: '30d',
        billingSource: 'subscription',
        billingEntityKey: 'all',
        agent: 'all',
        model: null,
        scope: 'all',
        customStart: '2026-12-01',
        customEnd: '2026-12-30'
      },
      now: NOW
    })

    expect(base.kpis.tokens).toBe(7000)
    expect(base.kpis.requests).toBe(2)
    expect(base.billing.summary.subscriptionTokens).toBe(7000)
    expect(base.billing.summary.apiTokens).toBe(0)

    const deepseekOption = base.billing.providerOptions.find((o) =>
      o.label.toLowerCase().includes('deepseek')
    )
    expect(deepseekOption).toBeDefined()

    const apiFiltered = buildKettuUsageViewModel({
      overview: emptyOverview(),
      modelRows: [],
      hourly: [],
      logRows,
      billingContext,
      filters: {
        range: '30d',
        billingSource: 'api',
        billingEntityKey: deepseekOption!.key,
        agent: 'all',
        model: null,
        scope: 'all',
        customStart: '2026-12-01',
        customEnd: '2026-12-30'
      },
      now: NOW
    })

    expect(apiFiltered.kpis.tokens).toBe(10000)
    expect(apiFiltered.kpis.requests).toBe(1)
    expect(apiFiltered.kpis.cost).toBeCloseTo(0.05, 4)
    expect(apiFiltered.breakdown.model.map((m) => m.key)).toEqual(['deepseek-v3'])
  })

  it('switches to 24-hour trend bars when range is today and drills down by model', () => {
    const todayModel = buildKettuUsageViewModel({
      overview: emptyOverview(),
      modelRows: [],
      hourly: [],
      logRows: makeLogEntries(),
      billingContext,
      filters: {
        range: 'today',
        billingSource: 'all',
        billingEntityKey: 'all',
        agent: 'all',
        model: 'claude-sonnet-4-6',
        scope: 'all',
        customStart: '2026-12-30',
        customEnd: '2026-12-30'
      },
      now: NOW
    })

    expect(todayModel.trend.unit).toBe('hour')
    expect(todayModel.trend.bars).toHaveLength(24)
    expect(todayModel.kpis.tokens).toBe(4000)
    expect(todayModel.kpis.requests).toBe(1)
  })

  it('projects per-model quota buckets with reset timestamps for countdown display', () => {
    const resetAt = NOW + 3 * 3_600_000
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: unit test stub for Translate default-value signature.
    const t = ((_key: string, defaultValue?: string) => defaultValue ?? _key) as Translate
    const groups = rateLimitsToUsageLimitGroups(
      {
        codex: null,
        claude: null,
        antigravity: {
          provider: 'antigravity',
          session: null,
          weekly: null,
          buckets: [
            {
              name: 'Gemini 3 Pro',
              usedPercent: 35,
              windowMinutes: 300,
              resetsAt: resetAt,
              resetDescription: null
            },
            {
              name: 'Claude Sonnet',
              usedPercent: 80,
              windowMinutes: 300,
              resetsAt: resetAt + 1_800_000,
              resetDescription: null
            }
          ],
          updatedAt: NOW,
          error: null,
          status: 'ok'
        },
        opencodeGo: null,
        kimi: null,
        minimax: null,
        grok: null,
        cursor: null,
        zcode: null,
        muse: null,
        minimaxCookieConfigured: false,
        minimaxApiKeyConfigured: false,
        opencodeGoApiKeyConfigured: false,
        grokAuthConfigured: false,
        cursorAuthConfigured: false,
        claudeTarget: { runtime: 'host', wslDistro: null },
        codexTarget: { runtime: 'host', wslDistro: null },
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: []
      },
      t
    )

    expect(groups).toHaveLength(1)
    expect(groups[0]?.id).toBe('antigravity')
    expect(groups[0]?.windows).toEqual([
      {
        id: 'bucket:Gemini 3 Pro',
        label: 'Gemini 3 Pro',
        usedPercent: 35,
        windowDurationMins: 300,
        resetsAt: resetAt
      },
      {
        id: 'bucket:Claude Sonnet',
        label: 'Claude Sonnet',
        usedPercent: 80,
        windowDurationMins: 300,
        resetsAt: resetAt + 1_800_000
      }
    ])
  })
})

import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

export const quotaFixtureNow = Date.now()

export const sampleQuotaProviders: ProviderRateLimits[] = [
  {
    provider: 'codex',
    status: 'ok',
    planType: 'plus',
    session: {
      usedPercent: 66,
      windowMinutes: 300,
      resetsAt: quotaFixtureNow + 3 * 3600_000,
      resetDescription: null
    },
    weekly: {
      usedPercent: 62,
      windowMinutes: 10080,
      resetsAt: quotaFixtureNow + 4 * 86400_000,
      resetDescription: null
    },
    updatedAt: quotaFixtureNow,
    error: null
  },
  {
    provider: 'claude',
    status: 'ok',
    planType: 'max_5x',
    session: {
      usedPercent: 85,
      windowMinutes: 300,
      resetsAt: quotaFixtureNow + 2 * 3600_000,
      resetDescription: null
    },
    weekly: {
      usedPercent: 40,
      windowMinutes: 10080,
      resetsAt: quotaFixtureNow + 5 * 86400_000,
      resetDescription: null
    },
    updatedAt: quotaFixtureNow,
    error: null
  },
  {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini Models · 5h',
        usedPercent: 63,
        windowMinutes: 300,
        resetsAt: quotaFixtureNow + 4 * 3600_000,
        resetDescription: null
      },
      {
        name: 'Gemini Models · weekly',
        usedPercent: 90,
        windowMinutes: 10080,
        resetsAt: quotaFixtureNow + 3 * 86400_000,
        resetDescription: null
      },
      {
        name: 'Claude and GPT models · 5h',
        usedPercent: 100,
        windowMinutes: 300,
        resetsAt: quotaFixtureNow + 1 * 3600_000,
        resetDescription: null
      },
      {
        name: 'Claude and GPT models · weekly',
        usedPercent: 100,
        windowMinutes: 10080,
        resetsAt: quotaFixtureNow + 2 * 86400_000,
        resetDescription: null
      }
    ],
    updatedAt: quotaFixtureNow,
    error: null
  }
]

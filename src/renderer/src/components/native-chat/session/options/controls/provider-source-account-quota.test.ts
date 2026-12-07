import { describe, expect, it } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import {
  formatProviderRateLimitsQuotaLines,
  resolveProviderSourceRateLimits
} from './provider-source-account-quota'

const zhT = ((key: string, fallback?: string) => {
  if (key === 'modelRoute.quotaFiveHour') {
    return '5小时'
  }
  if (key === 'modelRoute.quotaWeekly') {
    return '每周'
  }
  return fallback ?? key
}) as Parameters<typeof formatProviderRateLimitsQuotaLines>[1]

function codexReading(sessionUsed: number, weeklyUsed: number): ProviderRateLimits {
  return {
    provider: 'codex',
    status: 'ok',
    session: {
      usedPercent: sessionUsed,
      windowMinutes: 300,
      resetsAt: null,
      resetDescription: null
    },
    weekly: {
      usedPercent: weeklyUsed,
      windowMinutes: 10080,
      resetsAt: null,
      resetDescription: null
    },
    updatedAt: 1,
    error: null
  }
}

describe('provider-source-account-quota', () => {
  it('formats Codex 5h and weekly remaining percentages', () => {
    const lines = formatProviderRateLimitsQuotaLines(codexReading(66, 62), zhT)
    expect(lines).toEqual([
      [
        { label: '5小时', remainingPercent: 34 },
        { label: '每周', remainingPercent: 38 }
      ]
    ])
  })

  it('groups Antigravity buckets into Gemini and Claude/GPT lines with remaining percentages', () => {
    const reading: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      updatedAt: 1,
      error: null,
      buckets: [
        {
          name: 'Gemini Models · 5h',
          usedPercent: 63,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Gemini Models · weekly',
          usedPercent: 90,
          windowMinutes: 10080,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Claude and GPT models · 5h',
          usedPercent: 100,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Claude and GPT models · weekly',
          usedPercent: 100,
          windowMinutes: 10080,
          resetsAt: null,
          resetDescription: null
        }
      ]
    }
    const lines = formatProviderRateLimitsQuotaLines(reading, zhT)
    expect(lines).toEqual([
      [
        { label: 'Gemini 5小时', remainingPercent: 37 },
        { label: 'Gemini 每周', remainingPercent: 10 }
      ],
      [
        { label: 'Claude/GPT 5小时', remainingPercent: 0 },
        { label: 'Claude/GPT 每周', remainingPercent: 0 }
      ]
    ])
  })

  it('resolves active and inactive managed Codex accounts while ignoring API providers', () => {
    const active = codexReading(66, 62)
    const inactive = codexReading(15, 20)
    const rateLimits: RateLimitState = {
      ...createEmptyRateLimitState(),
      codex: active,
      inactiveCodexAccounts: [
        { accountId: 'acct-2', rateLimits: inactive, updatedAt: 1, isFetching: false }
      ]
    }

    expect(resolveProviderSourceRateLimits({ app: 'codex', provider: undefined, rateLimits })).toBe(
      active
    )

    expect(
      resolveProviderSourceRateLimits({
        app: 'codex',
        provider: {
          id: 'account:acct-2',
          name: 'second@example.com',
          current: false,
          subscription: true,
          models: []
        },
        rateLimits
      })
    ).toBe(inactive)

    expect(
      resolveProviderSourceRateLimits({
        app: 'codex',
        provider: {
          id: 'xsj-1000',
          name: 'xsj-1000',
          current: false,
          authentication: 'api',
          models: []
        },
        rateLimits
      })
    ).toBeNull()
  })

  it('retains cached windows during transient error status and matches inactive system-default key', () => {
    const staleErrorReading: ProviderRateLimits = {
      ...codexReading(25, 40),
      status: 'error',
      error: 'Temporary network error'
    }
    expect(formatProviderRateLimitsQuotaLines(staleErrorReading, zhT)).toEqual([
      [
        { label: '5小时', remainingPercent: 75 },
        { label: '每周', remainingPercent: 60 }
      ]
    ])

    const inactiveSystem = codexReading(10, 20)
    const rateLimits: RateLimitState = {
      ...createEmptyRateLimitState(),
      codex: codexReading(66, 62),
      inactiveCodexAccounts: [
        {
          accountId: 'codex-system-default',
          rateLimits: inactiveSystem,
          updatedAt: 1,
          isFetching: false
        }
      ]
    }
    expect(
      resolveProviderSourceRateLimits({
        app: 'codex',
        provider: {
          id: 'account:system',
          name: 'sys@example.com',
          current: false,
          subscription: true,
          models: []
        },
        rateLimits,
        settings: { activeCodexManagedAccountId: 'acct-2', activeClaudeManagedAccountId: null }
      })
    ).toBe(inactiveSystem)
  })
})

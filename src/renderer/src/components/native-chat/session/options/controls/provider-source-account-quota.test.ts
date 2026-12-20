import { describe, expect, it } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import {
  formatProviderRateLimitsQuotaLines,
  formatProviderSourceQuotaNumbers,
  isRateLimitRefreshFailedWithoutQuota,
  resolveProviderSourceRateLimits
} from './provider-source-account-quota'
import { selectProviderQuotaRingPair } from '../../../../status-bar/usage/ProviderQuotaRing'
import { getCcSwitchSourceStatusKey } from './t3-provider-status'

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
    const switching = {
      id: 'account:acct-2',
      name: 'second',
      current: true,
      subscription: true as const,
      models: []
    }
    expect(resolveProviderSourceRateLimits({ app: 'codex', provider: switching, rateLimits })).toBe(
      inactive
    )
    expect(
      resolveProviderSourceRateLimits({
        app: 'codex',
        provider: switching,
        rateLimits: {
          ...rateLimits,
          inactiveCodexAccounts: [],
          codex: {
            ...active,
            usageMetadata: {
              readingAccount: { accountId: 'acct-1', runtime: 'host', wslDistro: null }
            }
          }
        }
      })
    ).toBeNull()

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

  it('resolves inactive Antigravity accounts and flags failed refreshes without cached quota', () => {
    const failedAntigravity: ProviderRateLimits = {
      provider: 'antigravity',
      session: null,
      weekly: null,
      updatedAt: 1,
      status: 'error',
      error: 'The official Antigravity quota request could not complete.'
    }
    const rateLimits: RateLimitState = {
      ...createEmptyRateLimitState(),
      antigravity: {
        provider: 'antigravity',
        session: null,
        weekly: null,
        updatedAt: 1,
        status: 'ok',
        error: null,
        buckets: [
          {
            name: 'Gemini Models · 5h',
            usedPercent: 10,
            windowMinutes: 300,
            resetsAt: null,
            resetDescription: null
          }
        ]
      },
      inactiveAntigravityAccounts: [
        {
          accountId: 'agy-2',
          rateLimits: failedAntigravity,
          updatedAt: 1,
          isFetching: false
        }
      ]
    }
    const inactiveProvider = {
      id: 'antigravity-account:agy-2',
      name: 'oceandragon330@gmail.com',
      current: false,
      subscription: true as const,
      models: []
    }
    const resolved = resolveProviderSourceRateLimits({
      app: 'antigravity',
      provider: inactiveProvider,
      rateLimits
    })
    expect(resolved).toBe(failedAntigravity)
    expect(
      resolveProviderSourceRateLimits({
        app: 'antigravity',
        provider: { ...inactiveProvider, current: true },
        rateLimits
      })
    ).toBe(failedAntigravity)
    expect(isRateLimitRefreshFailedWithoutQuota(resolved)).toBe(true)
    expect(getCcSwitchSourceStatusKey({ provider: inactiveProvider, rateLimits: resolved })).toBe(
      'error'
    )

    const staleWithCache: ProviderRateLimits = {
      ...codexReading(25, 40),
      status: 'error',
      error: 'Temporary error'
    }
    expect(isRateLimitRefreshFailedWithoutQuota(staleWithCache)).toBe(false)
    expect(
      getCcSwitchSourceStatusKey({ provider: inactiveProvider, rateLimits: staleWithCache })
    ).toBe('ready')
  })

  it('selects only Gemini 5h and weekly windows for Antigravity ring and numeric provider rows', () => {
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
          usedPercent: 27,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Gemini Models · weekly',
          usedPercent: 60,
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
    expect(selectProviderQuotaRingPair(reading)).toEqual({
      outerUsedPercent: 27,
      innerUsedPercent: 60,
      hasReading: true
    })
    expect(formatProviderSourceQuotaNumbers(reading, zhT)).toEqual([
      { label: 'Gemini 5小时', remainingPercent: 73, tone: 'healthy' },
      { label: 'Gemini 每周', remainingPercent: 40, tone: 'warning' }
    ])
  })
})

import { describe, expect, it } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import {
  classifyWeeklyQuota,
  extractMonthlyRemainingPercent,
  extractShortRemainingPercent,
  extractWeeklyRemainingPercent,
  groupAccountsByWeeklyQuota,
  isWeeklyQuotaMetric,
  selectSidebarQuotaBars
} from './sidebar-account-weekly-quota'

function windowWithUsed(
  usedPercent: number,
  windowMinutes = 10_080,
  resetsAt: number | null = null
): RateLimitWindow {
  return { usedPercent, windowMinutes, resetsAt, resetDescription: null }
}

function reading(overrides: Partial<ProviderRateLimits> = {}): ProviderRateLimits {
  return {
    provider: 'codex',
    status: 'ok',
    session: windowWithUsed(10, 300),
    weekly: windowWithUsed(20),
    updatedAt: 1,
    error: null,
    ...overrides
  }
}

function account(
  id: string,
  options: { active?: boolean; weeklyUsed?: number | null; limits?: ProviderRateLimits } = {}
): ProviderQuotaAccountEntry {
  const isActive = options.active ?? false
  const limits =
    options.limits ??
    reading({
      weekly:
        options.weeklyUsed === null || options.weeklyUsed === undefined
          ? null
          : windowWithUsed(options.weeklyUsed)
    })
  return {
    id,
    label: `${id}@example.com`,
    isActive,
    canSwitch: !isActive,
    rateLimits: limits
  }
}

describe('extractWeeklyRemainingPercent and classifyWeeklyQuota', () => {
  it('classifies exhausted, low, and normal weekly remaining percentages', () => {
    expect(classifyWeeklyQuota(reading({ weekly: windowWithUsed(100) }))).toEqual({
      weeklyRemainingPercent: 0,
      status: 'exhausted'
    })
    expect(classifyWeeklyQuota(reading({ weekly: windowWithUsed(99) }))).toEqual({
      weeklyRemainingPercent: 1,
      status: 'low'
    })
    expect(classifyWeeklyQuota(reading({ weekly: windowWithUsed(95) }))).toEqual({
      weeklyRemainingPercent: 5,
      status: 'low'
    })
    expect(classifyWeeklyQuota(reading({ weekly: windowWithUsed(94) }))).toEqual({
      weeklyRemainingPercent: 6,
      status: 'normal'
    })
    expect(classifyWeeklyQuota(reading({ weekly: windowWithUsed(20) }))).toEqual({
      weeklyRemainingPercent: 80,
      status: 'normal'
    })
  })

  it('treats a missing weekly window, fetching, or unavailable readings as normal, never exhausted', () => {
    const noWeekly = reading({ weekly: null, session: windowWithUsed(100, 300) })
    expect(extractWeeklyRemainingPercent(noWeekly)).toBeNull()
    expect(classifyWeeklyQuota(noWeekly)).toEqual({
      weeklyRemainingPercent: null,
      status: 'normal'
    })

    const idle: ProviderRateLimits = {
      provider: 'codex',
      status: 'idle',
      session: null,
      weekly: null,
      updatedAt: 0,
      error: null
    }
    expect(classifyWeeklyQuota(idle)).toEqual({ weeklyRemainingPercent: null, status: 'normal' })

    const unavailable = reading({ status: 'unavailable', weekly: windowWithUsed(100) })
    expect(classifyWeeklyQuota(unavailable)).toEqual({
      weeklyRemainingPercent: null,
      status: 'normal'
    })
  })

  it('reads Antigravity weekly quota from the Gemini pool first', () => {
    const limits: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      updatedAt: 1,
      error: null,
      buckets: [
        { ...windowWithUsed(0, 300), name: 'Gemini Models · 5h' },
        { ...windowWithUsed(100), name: 'Gemini Models · weekly' },
        { ...windowWithUsed(0), name: 'Claude and GPT models · weekly' }
      ]
    }
    expect(classifyWeeklyQuota(limits)).toEqual({ weeklyRemainingPercent: 0, status: 'exhausted' })
  })

  it('falls back to any weekly bucket when Antigravity has no Gemini bucket', () => {
    const limits: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      updatedAt: 1,
      error: null,
      buckets: [
        { ...windowWithUsed(0, 300), name: 'Claude and GPT models · 5h' },
        { ...windowWithUsed(99), name: 'Claude and GPT models · weekly' }
      ]
    }
    expect(classifyWeeklyQuota(limits)).toEqual({ weeklyRemainingPercent: 1, status: 'low' })
  })

  it('does not misclassify 30-day monthly windows as weekly for sorting or card styling', () => {
    const monthlyOnly = reading({
      weekly: null,
      monthly: windowWithUsed(100, 43_200)
    })
    expect(extractWeeklyRemainingPercent(monthlyOnly)).toBeNull()
    expect(classifyWeeklyQuota(monthlyOnly)).toEqual({
      weeklyRemainingPercent: null,
      status: 'normal'
    })

    const monthlyBucket: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      updatedAt: 1,
      error: null,
      buckets: [{ ...windowWithUsed(100, 43_200), name: 'Gemini Models · monthly' }]
    }
    expect(classifyWeeklyQuota(monthlyBucket)).toEqual({
      weeklyRemainingPercent: null,
      status: 'normal'
    })

    expect(
      isWeeklyQuotaMetric({
        windowMinutes: 43_200,
        label: 'Monthly',
        rawLabel: 'Gemini Models · monthly'
      })
    ).toBe(false)
    expect(
      isWeeklyQuotaMetric({
        windowMinutes: 20_160,
        label: 'Monthly',
        rawLabel: 'Gemini Models · monthly'
      })
    ).toBe(false)
    expect(
      isWeeklyQuotaMetric({
        windowMinutes: 10_080,
        label: 'Weekly',
        rawLabel: 'Gemini Models · weekly'
      })
    ).toBe(true)
  })
})

describe('groupAccountsByWeeklyQuota', () => {
  it('pins the active account first, sorts available accounts by remaining weekly quota descending, and sinks exhausted accounts', () => {
    const accounts = [
      account('zero', { weeklyUsed: 100 }),
      account('low', { weeklyUsed: 99 }),
      account('active', { active: true, weeklyUsed: 60 }),
      account('high', { weeklyUsed: 10 }),
      account('tie-a', { weeklyUsed: 30 }),
      account('tie-b', { weeklyUsed: 30 })
    ]
    const groups = groupAccountsByWeeklyQuota(accounts)
    expect(groups.available.map((item) => [item.account.id, item.weekly.status])).toEqual([
      ['active', 'normal'],
      ['high', 'normal'],
      ['tie-a', 'normal'],
      ['tie-b', 'normal'],
      ['low', 'low']
    ])
    expect(groups.exhausted.map((item) => [item.account.id, item.weekly.status])).toEqual([
      ['zero', 'exhausted']
    ])
  })

  it('keeps an exhausted active account in the exhausted group with its status intact', () => {
    const groups = groupAccountsByWeeklyQuota([
      account('active-zero', { active: true, weeklyUsed: 100 }),
      account('high', { weeklyUsed: 10 })
    ])
    expect(groups.available.map((item) => item.account.id)).toEqual(['high'])
    expect(groups.exhausted.map((item) => [item.account.id, item.account.isActive])).toEqual([
      ['active-zero', true]
    ])
  })

  it('keeps accounts without weekly data available after known weekly accounts and handles all-available and all-exhausted lists', () => {
    const groups = groupAccountsByWeeklyQuota([
      account('unknown-a', { weeklyUsed: null }),
      account('high', { weeklyUsed: 10 }),
      account('mid', { weeklyUsed: 40 }),
      account('unknown-b', { weeklyUsed: null })
    ])
    expect(groups.exhausted).toEqual([])
    expect(groups.available.map((item) => [item.account.id, item.weekly.status])).toEqual([
      ['high', 'normal'],
      ['mid', 'normal'],
      ['unknown-a', 'normal'],
      ['unknown-b', 'normal']
    ])

    const availableOnly = groupAccountsByWeeklyQuota([account('ok', { weeklyUsed: 40 })])
    expect(availableOnly.exhausted).toEqual([])

    const allExhausted = groupAccountsByWeeklyQuota([
      account('a', { weeklyUsed: 100 }),
      account('b', { weeklyUsed: 100 })
    ])
    expect(allExhausted.available).toEqual([])
    expect(allExhausted.exhausted.map((item) => item.account.id)).toEqual(['a', 'b'])
  })
})

describe('selectSidebarQuotaBars', () => {
  it('selects 5h and weekly bars with normal, low, and exhausted statuses', () => {
    expect(
      selectSidebarQuotaBars(
        reading({ session: windowWithUsed(24, 300), weekly: windowWithUsed(57) })
      )
    ).toEqual([
      { window: 'short', remainingPercent: 76, status: 'normal' },
      { window: 'weekly', remainingPercent: 43, status: 'normal' }
    ])
    expect(
      selectSidebarQuotaBars(
        reading({ session: windowWithUsed(97, 300), weekly: windowWithUsed(95) })
      )
    ).toEqual([
      { window: 'short', remainingPercent: 3, status: 'low' },
      { window: 'weekly', remainingPercent: 5, status: 'low' }
    ])
    expect(
      selectSidebarQuotaBars(
        reading({ session: windowWithUsed(100, 300), weekly: windowWithUsed(100) })
      )
    ).toEqual([
      { window: 'short', remainingPercent: 0, status: 'exhausted' },
      { window: 'weekly', remainingPercent: 0, status: 'exhausted' }
    ])
  })

  it('omits missing windows and falls back to monthly only when weekly is absent', () => {
    expect(
      extractShortRemainingPercent(reading({ session: windowWithUsed(30, 300), weekly: null }))
    ).toBe(70)
    expect(
      extractShortRemainingPercent(reading({ session: null, weekly: windowWithUsed(20) }))
    ).toBeNull()
    expect(
      extractMonthlyRemainingPercent(reading({ weekly: null, monthly: windowWithUsed(80, 43_200) }))
    ).toBe(20)
    expect(
      selectSidebarQuotaBars(
        reading({ session: null, weekly: null, monthly: windowWithUsed(80, 43_200) })
      )
    ).toEqual([{ window: 'monthly', remainingPercent: 20, status: 'normal' }])
    expect(
      selectSidebarQuotaBars(
        reading({
          status: 'idle',
          session: null,
          weekly: null,
          updatedAt: 0
        })
      )
    ).toEqual([])
  })

  it('prefers the Antigravity Gemini pool for both bars', () => {
    const limits: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      updatedAt: 1,
      error: null,
      buckets: [
        { ...windowWithUsed(0, 300), name: 'Claude and GPT models · 5h' },
        { ...windowWithUsed(100), name: 'Claude and GPT models · weekly' },
        { ...windowWithUsed(20, 300), name: 'Gemini Models · 5h' },
        { ...windowWithUsed(40), name: 'Gemini Models · weekly' }
      ]
    }
    expect(selectSidebarQuotaBars(limits)).toEqual([
      { window: 'short', remainingPercent: 80, status: 'normal' },
      { window: 'weekly', remainingPercent: 60, status: 'normal' }
    ])
  })
})

it('pairs each remaining quota with its own reset time, including the monthly fallback', () => {
  const session = windowWithUsed(65, 300, 1800000000000)
  const monthly = windowWithUsed(79, 43200, 1802000000000)
  expect(selectSidebarQuotaBars(reading({ session, weekly: null, monthly }))).toEqual([
    { window: 'short', remainingPercent: 35, status: 'normal', resetsAt: 1800000000000 },
    { window: 'monthly', remainingPercent: 21, status: 'normal', resetsAt: 1802000000000 }
  ])
})

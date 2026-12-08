import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'
import {
  countAvailableQuotaAccounts,
  hasAnySettledQuotaAccount,
  isQuotaAccountAvailable
} from './provider-quota-account-availability'

const NOW = 1_796_696_000_000

function codexLimits(
  sessionUsed: number | null,
  weeklyUsed: number | null,
  status: ProviderRateLimits['status'] = 'ok'
): ProviderRateLimits {
  return {
    provider: 'codex',
    status,
    session:
      sessionUsed === null
        ? null
        : {
            usedPercent: sessionUsed,
            windowMinutes: 300,
            resetsAt: NOW + 3_600_000,
            resetDescription: null
          },
    weekly:
      weeklyUsed === null
        ? null
        : {
            usedPercent: weeklyUsed,
            windowMinutes: 10080,
            resetsAt: NOW + 86_400_000,
            resetDescription: null
          },
    updatedAt: sessionUsed === null && weeklyUsed === null ? 0 : NOW,
    error: status === 'error' ? 'Failed to fetch usage' : null
  }
}

function antigravityLimits(
  gemini5hUsed: number,
  geminiWeeklyUsed: number,
  claudeWeeklyUsed: number
): ProviderRateLimits {
  return {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini Models · 5h',
        usedPercent: gemini5hUsed,
        windowMinutes: 300,
        resetsAt: NOW + 3_600_000,
        resetDescription: null
      },
      {
        name: 'Gemini Models · weekly',
        usedPercent: geminiWeeklyUsed,
        windowMinutes: 10080,
        resetsAt: NOW + 86_400_000,
        resetDescription: null
      },
      {
        name: 'Claude and GPT models · weekly',
        usedPercent: claudeWeeklyUsed,
        windowMinutes: 10080,
        resetsAt: NOW + 86_400_000,
        resetDescription: null
      }
    ],
    updatedAt: NOW,
    error: null
  }
}

function entry(
  id: string,
  rateLimits: ProviderRateLimits,
  isActive = false
): ProviderQuotaAccountEntry {
  return {
    id,
    label: `${id}@example.com`,
    isActive,
    canSwitch: !isActive,
    rateLimits
  }
}

describe('provider quota available account counting', () => {
  it('counts only non-depleted, settled accounts instead of total registered accounts', () => {
    const accounts: ProviderQuotaAccountEntry[] = [
      entry('active-ok', codexLimits(64, 40), true),
      entry('backup-ok-refreshing', codexLimits(20, 15, 'fetching')),
      entry('depleted-5h', codexLimits(100, 35)),
      entry('depleted-weekly', codexLimits(10, 99.6)),
      entry('error-no-data', codexLimits(null, null, 'error')),
      entry('unfetched-idle', codexLimits(null, null, 'idle'))
    ]

    expect(accounts.map((item) => isQuotaAccountAvailable(item))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false
    ])
    expect(countAvailableQuotaAccounts(accounts)).toBe(2)
    expect(hasAnySettledQuotaAccount(accounts)).toBe(true)
  })

  it('tracks the Gemini quota pool for Antigravity ring account availability', () => {
    const geminiHealthyClaudeExhausted = entry('ag-1', antigravityLimits(25, 10, 100), true)
    const geminiWeeklyExhausted = entry('ag-2', antigravityLimits(20, 100, 0))
    const geminiFiveHourExhausted = entry('ag-3', antigravityLimits(100, 40, 0))

    expect(isQuotaAccountAvailable(geminiHealthyClaudeExhausted)).toBe(true)
    expect(isQuotaAccountAvailable(geminiWeeklyExhausted)).toBe(false)
    expect(isQuotaAccountAvailable(geminiFiveHourExhausted)).toBe(false)
    expect(
      countAvailableQuotaAccounts([
        geminiHealthyClaudeExhausted,
        geminiWeeklyExhausted,
        geminiFiveHourExhausted
      ])
    ).toBe(1)
  })

  it('suppresses badge settlement before any account has completed its initial fetch', () => {
    const coldStartAccounts = [
      entry('a1', codexLimits(null, null, 'fetching'), true),
      entry('a2', codexLimits(null, null, 'idle'))
    ]
    expect(hasAnySettledQuotaAccount(coldStartAccounts)).toBe(false)
    expect(countAvailableQuotaAccounts(coldStartAccounts)).toBe(0)
  })
})

import { describe, expect, it } from 'vitest'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getAlternateAccountQuotaSummary } from './alternate-account-quota'
import { resolveProviderSourceRateLimits } from '@/components/native-chat/session/options/controls/provider-source-account-quota'
import { buildProviderFieldQuotaSummary } from '@/components/native-chat/session/options/controls/provider-field-quota-summary'

describe('All-agents quota UI helpers', () => {
  it('recommends alternate Antigravity accounts when active Antigravity quota is depleted', () => {
    const depleted: ProviderRateLimits = {
      provider: 'antigravity',
      session: null,
      weekly: null,
      buckets: [
        {
          name: 'Gemini Models · 5h',
          usedPercent: 100,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        }
      ],
      updatedAt: 1,
      error: null,
      status: 'ok'
    }
    const state = createEmptyRateLimitState({
      antigravity: depleted,
      inactiveAntigravityAccounts: [
        {
          accountId: 'agy-backup',
          updatedAt: 1,
          isFetching: false,
          rateLimits: {
            ...depleted,
            buckets: [
              {
                name: 'Gemini Models · 5h',
                usedPercent: 25,
                windowMinutes: 300,
                resetsAt: null,
                resetDescription: null
              }
            ]
          }
        }
      ]
    })

    const summary = getAlternateAccountQuotaSummary(depleted, state)
    expect(summary).toEqual({
      availableCount: 1,
      bestAccountId: 'agy-backup',
      bestRemainingPercent: 75
    })
  })

  it('formats Grok monthly quota and balance in model picker footer', () => {
    const grokMonthly: ProviderRateLimits = {
      provider: 'grok',
      session: null,
      weekly: null,
      monthly: {
        usedPercent: 30,
        windowMinutes: 43_200,
        resetsAt: Date.now() + 86_400_000,
        resetDescription: null
      },
      updatedAt: Date.now(),
      error: null,
      status: 'ok'
    }
    const state = createEmptyRateLimitState({ grok: grokMonthly })
    expect(resolveProviderSourceRateLimits({ app: 'grok', rateLimits: state })).toBe(grokMonthly)
    const footer = buildProviderFieldQuotaSummary({
      app: 'grok',
      reading: grokMonthly
    })
    expect(footer?.progressPercent).toBe(70)
    expect(footer?.primaryDuration).toBe('30d')
  })

  it('shows friendly pay-as-you-go status for DeepSeek Harness (dsh) instead of unavailable', () => {
    const summary = buildProviderFieldQuotaSummary({
      app: 'dsh',
      reading: null
    })
    expect(summary).not.toBeNull()
    expect(summary?.tone).toBe('neutral')
    expect(summary?.headerBadge).toBeTruthy()
    expect(summary?.rightLabel).toBeTruthy()
  })
})

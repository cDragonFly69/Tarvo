import { describe, expect, it } from 'vitest'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getAlternateAccountQuotaSummary } from './alternate-account-quota'
import {
  isRateLimitRefreshFailedWithoutQuota,
  resolveProviderSourceRateLimits
} from '@/components/native-chat/session/options/controls/provider-source-account-quota'
import { buildProviderFieldQuotaSummary } from '@/components/native-chat/session/options/controls/provider-field-quota-summary'
import { withNativeChatResumeCommand } from '@/components/native-chat/composer/pickers/use-native-chat-resume-command'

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

  it('keeps cached Grok monthly or extraUsage readings visible during transient refresh errors', () => {
    const grokWithMonthly: ProviderRateLimits = {
      provider: 'grok',
      session: null,
      weekly: null,
      monthly: {
        usedPercent: 40,
        windowMinutes: 43_200,
        resetsAt: Date.now() + 86_400_000,
        resetDescription: null
      },
      updatedAt: Date.now(),
      error: 'temporary network error',
      status: 'error'
    }
    const grokWithExtra: ProviderRateLimits = {
      provider: 'grok',
      session: null,
      weekly: null,
      extraUsage: {
        enabled: true,
        disabledReason: null,
        resetsAt: null,
        unit: 'currency',
        currencyCode: 'USD',
        balance: 12.5,
        spent: null,
        spendLimit: null,
        spentPercent: null
      },
      updatedAt: Date.now(),
      error: 'temporary network error',
      status: 'error'
    }
    const grokEmptyError: ProviderRateLimits = {
      provider: 'grok',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: 'temporary network error',
      status: 'error'
    }
    expect(isRateLimitRefreshFailedWithoutQuota(grokWithMonthly)).toBe(false)
    expect(isRateLimitRefreshFailedWithoutQuota(grokWithExtra)).toBe(false)
    expect(isRateLimitRefreshFailedWithoutQuota(grokEmptyError)).toBe(true)
  })

  it('uses all-agent English fallback description for /usage slash command', () => {
    const commands = withNativeChatResumeCommand([], true)
    const usage = commands.find((cmd) => cmd.name === 'usage')
    expect(usage?.description).toBe('Show usage and quota for this chat’s agent account')
  })
})

import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { countAvailableQuotaAccounts, isProviderQuotaFetchFailed } from './ProviderQuotaRing'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'
import {
  buildBoundedArcDashArray,
  interpolateQuotaColor,
  resolveQuotaVisualTier
} from './quota-visual-spec'

describe('quota-visual-spec', () => {
  it('classifies remaining percentage tiers and fetch failures accurately', () => {
    expect(resolveQuotaVisualTier(100)).toBe('green')
    expect(resolveQuotaVisualTier(61)).toBe('green')
    expect(resolveQuotaVisualTier(60)).toBe('amber')
    expect(resolveQuotaVisualTier(31)).toBe('amber')
    expect(resolveQuotaVisualTier(25)).toBe('low')
    expect(resolveQuotaVisualTier(15)).toBe('critical-dashed')
    expect(resolveQuotaVisualTier(1)).toBe('critical-dashed')
    expect(resolveQuotaVisualTier(0)).toBe('depleted')
    expect(resolveQuotaVisualTier(80, true)).toBe('failed')

    expect(interpolateQuotaColor(80)).toBe('rgb(16, 185, 129)')
    expect(interpolateQuotaColor(45)).toBe('rgb(245, 158, 11)')
    expect(interpolateQuotaColor(10)).toBe('rgb(239, 68, 68)')
  })

  it('builds even-length bounded clockwise dasharrays whose active span never overflows or flips', () => {
    const circ = 320.44
    for (const pct of [15, 12, 8, 4, 1]) {
      const arcLen = circ * (pct / 100)
      const parts = buildBoundedArcDashArray(arcLen, circ, 5.6, 4).split(' ').map(Number)
      expect(parts.length % 2).toBe(0)
      const activeSpan = parts.slice(0, -1).reduce((sum, v) => sum + v, 0)
      expect(activeSpan).toBeLessThanOrEqual(arcLen + 0.05)
      expect(activeSpan).toBeGreaterThan(0)
      const trailingGap = parts.at(-1)!
      expect(trailingGap).toBeGreaterThanOrEqual(circ)
    }
  })

  it('counts only currently available accounts and excludes 0% depleted or failed accounts', () => {
    const makeCodex = (
      id: string,
      status: ProviderRateLimits['status'],
      sessionUsed: number | null,
      weeklyUsed: number | null
    ): ProviderQuotaAccountEntry => ({
      id,
      label: `${id}@example.com`,
      isActive: id === 'a1',
      rateLimits: {
        provider: 'codex',
        status,
        session:
          sessionUsed === null
            ? null
            : {
                usedPercent: sessionUsed,
                windowMinutes: 300,
                resetsAt: null,
                resetDescription: null
              },
        weekly:
          weeklyUsed === null
            ? null
            : {
                usedPercent: weeklyUsed,
                windowMinutes: 10080,
                resetsAt: null,
                resetDescription: null
              },
        updatedAt: 1,
        error: status === 'error' ? 'Failed' : null
      }
    })

    const accounts: ProviderQuotaAccountEntry[] = [
      makeCodex('a1', 'ok', 22, 35),
      makeCodex('a2', 'ok', 88, 40),
      makeCodex('a3', 'ok', 100, 30),
      makeCodex('a4', 'error', null, null),
      makeCodex('a5', 'unavailable', null, null)
    ]

    expect(countAvailableQuotaAccounts(accounts)).toBe(2)
    expect(isProviderQuotaFetchFailed(accounts[3]!.rateLimits)).toBe(true)
    expect(isProviderQuotaFetchFailed(accounts[0]!.rateLimits)).toBe(false)
  })
})

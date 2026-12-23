import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { buildGrokAccountEntries } from './grok-provider-quota-accounts'

const reading: ProviderRateLimits = {
  provider: 'grok',
  session: null,
  weekly: { usedPercent: 12, resetsAt: null, windowMinutes: 10080, resetDescription: null },
  updatedAt: 1,
  status: 'ok',
  error: null
}

const placeholder = (): ProviderRateLimits => ({
  ...reading,
  weekly: null,
  status: 'idle'
})

describe('buildGrokAccountEntries', () => {
  it('keeps this computer’s login switchable after a saved account is in use', () => {
    const entries = buildGrokAccountEntries(
      reading,
      {
        grokManagedAccounts: [
          {
            id: 'acct-one',
            email: 'one@example.com',
            userId: 'u',
            teamId: 't',
            managedHomePath: '/tmp/grok',
            createdAt: 1,
            updatedAt: 2,
            lastAuthenticatedAt: 2
          }
        ],
        activeGrokManagedAccountId: 'acct-one',
        managedAccountDisplayNames: { grok: { 'acct-one': 'Work' } }
      },
      placeholder
    )
    expect(
      entries.map((entry) => ({
        id: entry.id,
        label: entry.label,
        isActive: entry.isActive,
        canSwitch: entry.canSwitch
      }))
    ).toEqual([
      { id: 'grok:system-default', label: 'System Default', isActive: false, canSwitch: true },
      { id: 'acct-one', label: 'Work', isActive: true, canSwitch: false }
    ])
    expect(entries[1]?.rateLimits).toBe(reading)
    expect(entries[0]?.rateLimits.status).toBe('idle')
  })

  it('uses the translated name for this computer’s login', () => {
    const entries = buildGrokAccountEntries(reading, null, placeholder, '本机已登录的 Grok 账号')
    expect(entries[0]?.label).toBe('本机已登录的 Grok 账号')
  })
})

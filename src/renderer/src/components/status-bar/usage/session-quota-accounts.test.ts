import { expect, it } from 'vitest'
import { buildProviderQuotaAccountEntries } from './provider-quota-ring-accounts'
import { sessionQuotaAccounts } from './use-active-session-quota-accounts'

it('keeps the Codex API provider separate from the global subscription and its quota', () => {
  const providerId = `ccs-${'a'.repeat(64)}`
  const selection = {
    route: { app: 'codex' as const, model: 'gpt-6.3-astra', providerId },
    canChange: false,
    nativeAccount: {
      kind: 'account' as const,
      email: 'owner@example.test',
      source: 'running' as const
    },
    effectiveRoute: {
      providerId,
      providerLabel: 'xsj-1000',
      authentication: 'api' as const,
      source: 'cc_switch_route'
    }
  }
  const entries = buildProviderQuotaAccountEntries({
    provider: {
      provider: 'codex',
      session: { usedPercent: 73, resetsAt: null, windowMinutes: 300, resetDescription: null },
      weekly: null,
      updatedAt: 1,
      status: 'ok',
      error: null
    },
    rateLimits: null,
    settings: null,
    systemDefaultLabel: 'owner@example.test',
    sessionActiveAccount: sessionQuotaAccounts(selection).codex
  })
  expect(entries[0]).toMatchObject({
    label: 'xsj-1000',
    isActive: true,
    canSwitch: false,
    rateLimits: { session: null }
  })
  expect(entries[1]).toMatchObject({
    label: 'owner@example.test',
    isActive: false,
    rateLimits: { session: { usedPercent: 73 } }
  })
})

import { expect, it } from 'vitest'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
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

it('folds duplicate __system_default__ quota entry when Codex workspace matches a managed account', () => {
  const entries = buildProviderQuotaAccountEntries({
    provider: {
      provider: 'codex',
      session: { usedPercent: 10, resetsAt: null, windowMinutes: 300, resetDescription: null },
      weekly: null,
      updatedAt: 1,
      status: 'ok',
      error: null
    },
    rateLimits: {
      claude: null,
      codex: null,
      opencodeGo: null,
      kimi: null,
      minimax: null,
      grok: null,
      cursor: null,
      zcode: null,
      muse: null,
      antigravity: null,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: [
        {
          accountId: HOST_SYSTEM_DEFAULT_USAGE_IDS.codex,
          updatedAt: 1,
          isFetching: false,
          rateLimits: {
            provider: 'codex',
            session: {
              usedPercent: 10,
              resetsAt: null,
              windowMinutes: 300,
              resetDescription: null
            },
            weekly: null,
            updatedAt: 1,
            status: 'ok',
            error: null
          }
        }
      ],
      claudeTarget: { runtime: 'host', wslDistro: null },
      codexTarget: { runtime: 'host', wslDistro: null },
      minimaxCookieConfigured: false,
      minimaxApiKeyConfigured: false,
      opencodeGoApiKeyConfigured: false,
      grokAuthConfigured: false,
      cursorAuthConfigured: false
    },
    settings: {
      activeCodexManagedAccountId: 'managed-team',
      codexManagedAccounts: [
        {
          id: 'managed-team',
          email: 'owner@example.test',
          managedHomePath: '/tmp/codex-managed',
          providerAccountId: 'acct-team-1',
          workspaceAccountId: 'acct-team-1',
          createdAt: 1,
          updatedAt: 1,
          lastAuthenticatedAt: 1
        }
      ],
      activeClaudeManagedAccountId: null,
      claudeManagedAccounts: []
    },
    systemDefaultLabel: 'System Default',
    systemDefaultIdentity: {
      email: 'owner@example.test',
      providerAccountId: 'acct-team-1',
      workspaceAccountId: 'acct-team-1'
    }
  })

  expect(entries.map((entry) => entry.id)).toEqual(['managed-team'])
})

it('preserves __system_default__ quota entry when same email points to a distinct workspace', () => {
  const entries = buildProviderQuotaAccountEntries({
    provider: {
      provider: 'codex',
      session: { usedPercent: 10, resetsAt: null, windowMinutes: 300, resetDescription: null },
      weekly: null,
      updatedAt: 1,
      status: 'ok',
      error: null
    },
    rateLimits: {
      claude: null,
      codex: null,
      opencodeGo: null,
      kimi: null,
      minimax: null,
      grok: null,
      cursor: null,
      zcode: null,
      muse: null,
      antigravity: null,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: [
        {
          accountId: HOST_SYSTEM_DEFAULT_USAGE_IDS.codex,
          updatedAt: 1,
          isFetching: false,
          rateLimits: {
            provider: 'codex',
            session: {
              usedPercent: 40,
              resetsAt: null,
              windowMinutes: 300,
              resetDescription: null
            },
            weekly: null,
            updatedAt: 1,
            status: 'ok',
            error: null
          }
        }
      ],
      claudeTarget: { runtime: 'host', wslDistro: null },
      codexTarget: { runtime: 'host', wslDistro: null },
      minimaxCookieConfigured: false,
      minimaxApiKeyConfigured: false,
      opencodeGoApiKeyConfigured: false,
      grokAuthConfigured: false,
      cursorAuthConfigured: false
    },
    settings: {
      activeCodexManagedAccountId: 'managed-team',
      codexManagedAccounts: [
        {
          id: 'managed-team',
          email: 'owner@example.test',
          managedHomePath: '/tmp/codex-managed',
          providerAccountId: 'acct-team-1',
          workspaceAccountId: 'acct-team-1',
          createdAt: 1,
          updatedAt: 1,
          lastAuthenticatedAt: 1
        }
      ],
      activeClaudeManagedAccountId: null,
      claudeManagedAccounts: []
    },
    systemDefaultLabel: 'System Default',
    systemDefaultIdentity: {
      email: 'owner@example.test',
      providerAccountId: 'acct-personal',
      workspaceAccountId: 'acct-personal'
    }
  })

  expect(entries.map((entry) => entry.id)).toEqual([
    'managed-team',
    HOST_SYSTEM_DEFAULT_USAGE_IDS.codex
  ])
})

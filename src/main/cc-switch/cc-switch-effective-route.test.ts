import { describe, expect, it, vi } from 'vitest'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { getSystemCodexHomePath } from '../codex/configuration/homes/codex-home-paths'

vi.mock('./cc-switch-route-worker-client', () => ({
  listCcSwitchProvidersOffMain: vi.fn(async () => [])
}))

vi.mock('./native-cli-route', () => ({
  readNativeCliRoute: vi.fn(async () => undefined)
}))

vi.mock('../claude-accounts/profiles/routing/claude-profile-installed-router', () => ({
  getClaudeProfileRouter: () => ({
    accountHome: (id: string) => `/mock-claude-accounts/${id}`,
    systemDefaultHome: () => '/mock-claude-system',
    systemDefaultLogin: () => ({ email: 'dev@example.test' })
  })
}))

import { attachSessionEffectiveRoute } from './cc-switch-effective-route'

function makeSession(provider: 'codex' | 'claude', accountHome: string): AgentSessionRecord {
  return {
    id: `session-${provider}`,
    provider,
    location: { executionHostId: 'local', wslDistro: null },
    accountHome: {
      variable: provider === 'codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR',
      path: accountHome
    },
    options: {}
  } as unknown as AgentSessionRecord
}

describe('attachSessionEffectiveRoute when account:system is folded', () => {
  it('resolves Codex effectiveRoute.providerId and nativeAccount.accountId to the folded managed account', async () => {
    const result = await attachSessionEffectiveRoute(
      makeSession('codex', getSystemCodexHomePath()),
      {
        route: null,
        canChange: true,
        nativeAccount: {
          kind: 'account',
          accountId: 'system',
          email: 'owner@example.test',
          source: 'next-turn'
        }
      },
      {
        settings: {
          codexManagedAccounts: [
            {
              id: 'managed-team',
              email: 'owner@example.test',
              managedHomePath: '/mock-codex-accounts/managed-team',
              providerAccountId: 'ws-team-1',
              workspaceAccountId: 'ws-team-1',
              createdAt: 1,
              updatedAt: 1,
              lastAuthenticatedAt: 1
            }
          ]
        },
        accountService: {
          listAccounts: async () => ({
            activeAccountId: null,
            systemDefault: {
              hasAuth: true,
              authKind: 'oauth',
              email: 'owner@example.test',
              providerAccountId: 'ws-team-1',
              workspaceAccountId: 'ws-team-1',
              workspaceLabel: 'Team'
            },
            accounts: [
              {
                id: 'managed-team',
                email: 'owner@example.test',
                providerAccountId: 'ws-team-1',
                workspaceAccountId: 'ws-team-1',
                createdAt: 1,
                updatedAt: 1,
                lastAuthenticatedAt: 1
              }
            ]
          })
        },
        claudeAccounts: {
          listAccounts: () => ({ activeAccountId: null, accounts: [] })
        }
      }
    )

    expect(result.effectiveRoute?.providerId).toBe('account:managed-team')
    expect(result.nativeAccount).toMatchObject({
      kind: 'account',
      accountId: 'managed-team'
    })
  })

  it('resolves Claude effectiveRoute.providerId to the folded managed account when activeAccountId is null', async () => {
    const result = await attachSessionEffectiveRoute(
      makeSession('claude', '/mock-claude-system'),
      {
        route: null,
        canChange: true
      },
      {
        settings: {
          claudeManagedAccounts: [
            {
              id: 'claude-org-1',
              email: 'dev@example.test',
              managedAuthPath: '/mock-claude-accounts/claude-org-1',
              authMethod: 'subscription-oauth',
              organizationUuid: 'org-same-1',
              createdAt: 1,
              updatedAt: 1,
              lastAuthenticatedAt: 1
            }
          ]
        },
        accountService: {
          listAccounts: async () => ({ activeAccountId: null, accounts: [] })
        },
        claudeAccounts: {
          listAccounts: () => ({
            activeAccountId: null,
            systemDefaultEmail: 'dev@example.test',
            systemDefaultOrganizationUuid: 'org-same-1',
            accounts: [
              {
                id: 'claude-org-1',
                email: 'dev@example.test',
                authMethod: 'subscription-oauth',
                organizationUuid: 'org-same-1',
                createdAt: 1,
                updatedAt: 1,
                lastAuthenticatedAt: 1
              }
            ]
          })
        }
      }
    )

    expect(result.effectiveRoute?.providerId).toBe('account:claude-org-1')
  })
})

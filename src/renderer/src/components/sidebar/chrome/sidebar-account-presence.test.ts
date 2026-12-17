import { describe, expect, it } from 'vitest'
import { getUsageProviderAccountsSectionId } from '@/components/status-bar/usage/usage-provider-settings-target'
import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  filterProvidersWithAddedAccounts,
  SIDEBAR_ADD_ACCOUNT_PROVIDERS
} from './sidebar-account-presence'

function provider(provider: ProviderRateLimits['provider']): ProviderRateLimits {
  return {
    provider,
    status: 'ok',
    session: null,
    weekly: null,
    updatedAt: 1,
    error: null
  }
}

const allProviders = (
  [
    'claude',
    'codex',
    'antigravity',
    'opencode-go',
    'minimax',
    'grok',
    'cursor',
    'zcode',
    'kimi',
    'muse'
  ] as const
).map(provider)

const emptySettings = {
  codexManagedAccounts: [],
  claudeManagedAccounts: [],
  opencodeSessionCookie: ''
}

const unsavedAntigravity: AntigravityAccountState = {
  accounts: [],
  activeAccountId: null,
  selectedAccountId: null,
  currentAccount: {
    email: 'unsaved@example.com',
    subject: 'unsaved',
    authMethod: 'google',
    identityKnown: true
  }
}

describe('sidebar account presence', () => {
  it('treats an empty configuration and an unsaved agy login as no added accounts', () => {
    expect(
      filterProvidersWithAddedAccounts(allProviders, {
        settings: emptySettings,
        rateLimits: {
          opencodeGoApiKeyConfigured: false,
          minimaxCookieConfigured: false,
          minimaxApiKeyConfigured: false,
          grokAuthConfigured: false,
          cursorAuthConfigured: false,
          zcodePlanApiKeyConfigured: false
        },
        antigravityAccounts: unsavedAntigravity
      })
    ).toEqual([])
  })

  it('keeps only providers with saved managed accounts, saved agy accounts, or configured credentials', () => {
    const selected = filterProvidersWithAddedAccounts(allProviders, {
      settings: {
        codexManagedAccounts: [{ id: 'codex-a' } as never],
        claudeManagedAccounts: [],
        opencodeSessionCookie: 'session=abc'
      },
      rateLimits: {
        opencodeGoApiKeyConfigured: false,
        minimaxCookieConfigured: false,
        minimaxApiKeyConfigured: true,
        grokAuthConfigured: false,
        cursorAuthConfigured: true,
        zcodePlanApiKeyConfigured: false
      },
      antigravityAccounts: {
        ...unsavedAntigravity,
        accounts: [
          {
            id: 'agy-a',
            email: 'a@example.com',
            subject: null,
            authMethod: 'google',
            createdAt: 1,
            updatedAt: 1
          }
        ]
      }
    })
    expect(selected.map((item) => item.provider)).toEqual([
      'codex',
      'antigravity',
      'opencode-go',
      'minimax',
      'cursor'
    ])
  })

  it('offers every provider that has a settings section in the Add account chooser', () => {
    expect(
      SIDEBAR_ADD_ACCOUNT_PROVIDERS.every((id) => getUsageProviderAccountsSectionId(id) !== null)
    ).toBe(true)
  })
})

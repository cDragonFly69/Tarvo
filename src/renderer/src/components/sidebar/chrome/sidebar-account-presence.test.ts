import { describe, expect, it } from 'vitest'
import { getUsageProviderAccountsSectionId } from '@/components/status-bar/usage/usage-provider-settings-target'
import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  filterProvidersWithAddedAccounts,
  providerHasAddedAccounts,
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

const noConfiguredCredentials = {
  opencodeGoApiKeyConfigured: false,
  minimaxCookieConfigured: false,
  minimaxApiKeyConfigured: false,
  grokAuthConfigured: false,
  cursorAuthConfigured: false,
  zcodePlanApiKeyConfigured: false
}

const signedInCodex: ProviderRateLimits = {
  provider: 'codex',
  status: 'ok',
  session: { usedPercent: 20, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: 40, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: 1,
  error: null,
  usageMetadata: { source: 'oauth', authProvenance: 'system' }
}

const signedInClaude: ProviderRateLimits = {
  provider: 'claude',
  status: 'ok',
  session: { usedPercent: 10, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: 30, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: 1,
  error: null,
  usageMetadata: { source: 'oauth', authProvenance: 'system' }
}

const signedOutCodex: ProviderRateLimits = {
  provider: 'codex',
  status: 'unavailable',
  session: null,
  weekly: null,
  updatedAt: 1,
  error: 'Codex not signed in'
}

const signedOutClaude: ProviderRateLimits = {
  provider: 'claude',
  status: 'unavailable',
  session: null,
  weekly: null,
  updatedAt: 1,
  error: 'No subscription plan — API key billing',
  usageMetadata: { failureKind: 'missing-credentials', attemptedSources: [] }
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
  it('keeps a saved Grok account visible before usage has been read', () => {
    expect(
      providerHasAddedAccounts('grok', {
        settings: { ...emptySettings, grokManagedAccounts: [{ id: 'acct' } as never] },
        rateLimits: noConfiguredCredentials
      })
    ).toBe(true)
  })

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

  it('shows Codex when only a signed-in system default Codex account exists', () => {
    const input = {
      settings: emptySettings,
      rateLimits: { ...noConfiguredCredentials, codex: signedInCodex, claude: signedOutClaude },
      antigravityAccounts: unsavedAntigravity
    }
    expect(
      filterProvidersWithAddedAccounts(allProviders, input).map((item) => item.provider)
    ).toEqual(['codex'])
    expect(providerHasAddedAccounts('codex', input)).toBe(true)
    expect(providerHasAddedAccounts('claude', input)).toBe(false)
  })

  it('shows Claude when only a signed-in system default Claude account exists', () => {
    const input = {
      settings: emptySettings,
      rateLimits: { ...noConfiguredCredentials, codex: signedOutCodex, claude: signedInClaude },
      antigravityAccounts: unsavedAntigravity
    }
    expect(
      filterProvidersWithAddedAccounts(allProviders, input).map((item) => item.provider)
    ).toEqual(['claude'])
    expect(providerHasAddedAccounts('claude', input)).toBe(true)
    expect(providerHasAddedAccounts('codex', input)).toBe(false)
  })

  it('hides Codex and Claude when neither managed nor signed-in system default accounts exist', () => {
    const input = {
      settings: emptySettings,
      rateLimits: { ...noConfiguredCredentials, codex: signedOutCodex, claude: signedOutClaude },
      antigravityAccounts: unsavedAntigravity
    }
    expect(providerHasAddedAccounts('codex', input)).toBe(false)
    expect(providerHasAddedAccounts('claude', input)).toBe(false)
    expect(filterProvidersWithAddedAccounts(allProviders, input)).toEqual([])
    expect(allProviders.every((item) => !providerHasAddedAccounts(item.provider, input))).toBe(true)
  })

  it('does not treat missing credentials, placeholders, or an idle snapshot as a signed-in system default', () => {
    const cases: ProviderRateLimits[] = [
      {
        ...signedInClaude,
        status: 'error',
        session: null,
        weekly: null,
        error: 'Sign in again to use this account.',
        usageMetadata: { failureKind: 'missing-credentials' }
      },
      {
        ...signedInClaude,
        status: 'error',
        session: null,
        weekly: null,
        error: 'Owner not set up',
        usageMetadata: {
          ownerNotSetUp: { kind: 'not-configured', ownerLabel: 'Host', signInSavedHereOnly: false }
        }
      },
      {
        ...signedInClaude,
        status: 'error',
        session: null,
        weekly: null,
        error: 'Unverifiable owner',
        usageMetadata: { unverifiableOwner: true }
      },
      {
        ...signedInClaude,
        status: 'idle',
        session: null,
        weekly: null
      }
    ]
    for (const snapshot of cases) {
      expect(
        providerHasAddedAccounts('claude', {
          settings: emptySettings,
          rateLimits: { ...noConfiguredCredentials, claude: snapshot }
        })
      ).toBe(false)
    }
  })

  it('offers every provider that has a settings section in the Add account chooser', () => {
    expect(
      SIDEBAR_ADD_ACCOUNT_PROVIDERS.every((id) => getUsageProviderAccountsSectionId(id) !== null)
    ).toBe(true)
  })
})

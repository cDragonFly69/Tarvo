import { describe, expect, it } from 'vitest'
import {
  browsedSourceLabel,
  isProviderAccountAuth,
  isProviderApiAuth,
  resolveSessionProviderDisplay,
  selectSessionDisplayProviderId
} from './provider-auth-mode'

describe('provider-auth-mode', () => {
  const account = {
    id: 'account:managed',
    name: 'owner@example.test',
    authentication: 'official' as const,
    current: true,
    models: []
  }
  const api = {
    id: `ccs-${'a'.repeat(64)}`,
    name: 'xsj-1000',
    authentication: 'api' as const,
    current: true,
    models: []
  }
  const providers = [account, api]
  const official = {
    providerId: account.id,
    providerLabel: account.name,
    authentication: account.authentication,
    source: 'provider_default'
  }

  it('keeps a Codex API subtitle separate from a managed login across catalog and route changes', () => {
    const selection = {
      canChange: false,
      route: { app: 'codex' as const, model: 'gpt-6.3-astra', providerId: api.id },
      nativeAccount: { kind: 'account' as const, source: 'running' as const, email: account.name },
      effectiveRoute: official
    }
    expect(resolveSessionProviderDisplay({ providers, selection })).toMatchObject({
      apiProvider: true,
      providerLabel: 'xsj-1000'
    })
    expect(
      resolveSessionProviderDisplay({ providers: [account], selection }).providerLabel
    ).toBeUndefined()
    const native = {
      ...selection,
      route: null,
      nativeAccount: { kind: 'api-key' as const, source: 'running' as const }
    }
    expect(resolveSessionProviderDisplay({ providers, selection: native })).toMatchObject({
      apiProvider: true,
      providerLabel: 'xsj-1000'
    })
    expect(
      resolveSessionProviderDisplay({ providers: [account], selection: native }).providerLabel
    ).toBeUndefined()
  })

  it('keeps the running OAuth account when the effective default still identifies an API provider', () => {
    const selection = {
      canChange: false,
      route: null,
      nativeAccount: {
        kind: 'account' as const,
        source: 'running' as const,
        accountId: 'managed',
        email: account.name
      },
      effectiveRoute: {
        providerId: api.id,
        providerLabel: api.name,
        authentication: api.authentication,
        source: 'provider_default'
      }
    }
    for (const catalog of [providers, [api], []]) {
      expect(resolveSessionProviderDisplay({ selection, providers: catalog })).toMatchObject({
        apiProvider: false,
        providerLabel: 'owner@example.test'
      })
    }
  })

  it('recognizes account logins by flag, official auth, or account provider IDs', () => {
    expect(isProviderAccountAuth({ id: 'account:abc', authentication: 'official' })).toBe(true)
    expect(isProviderAccountAuth({ id: 'account:system', authentication: 'api' })).toBe(true)
    expect(isProviderAccountAuth({ id: 'antigravity-account:ag-1', authentication: 'api' })).toBe(
      true
    )
    expect(isProviderAccountAuth({ id: 'ccs-official', authentication: 'official' })).toBe(true)
    expect(isProviderAccountAuth({ id: 'ccs-sub', subscription: true })).toBe(true)
    expect(isProviderAccountAuth({ id: `ccs-${'a'.repeat(64)}`, authentication: 'api' })).toBe(
      false
    )
  })

  it('never reports an account provider with stale API metadata as an API-key route', () => {
    const staleAccountProvider = { id: 'account:system', authentication: 'api' as const }
    expect(isProviderApiAuth(staleAccountProvider)).toBe(false)
    const staleGatewayAccount = { id: 'antigravity-account:acct-1', authentication: 'api' as const }
    expect(isProviderApiAuth(staleGatewayAccount)).toBe(false)
    expect(isProviderApiAuth({ id: `ccs-${'b'.repeat(64)}`, authentication: 'api' })).toBe(true)
    expect(isProviderApiAuth({ id: 'ccs-official', authentication: 'official' })).toBe(false)
  })

  it('keeps an account-logged-in session off an API provider fallback until an account provider exists', () => {
    const api = { id: `ccs-${'c'.repeat(64)}`, authentication: 'api' as const, current: true }
    const account = { id: 'account:system', authentication: 'official' as const, current: true }
    expect(
      selectSessionDisplayProviderId({
        effectiveProviderId: api.id,
        providers: [account, api],
        nativeAccountKind: 'account'
      })
    ).toBe(account.id)
    expect(
      selectSessionDisplayProviderId({
        effectiveProviderId: api.id,
        providers: [api],
        nativeAccountKind: 'account'
      })
    ).toBeUndefined()
    // An explicit API route stays API.
    expect(
      selectSessionDisplayProviderId({
        explicitRouteProviderId: api.id,
        effectiveProviderId: api.id,
        providers: [account, api],
        nativeAccountKind: 'account'
      })
    ).toBe(api.id)
    // A real API-key session keeps its API provider.
    expect(
      selectSessionDisplayProviderId({
        effectiveProviderId: api.id,
        providers: [account, api],
        nativeAccountKind: 'api-key'
      })
    ).toBe(api.id)
  })

  it('resolves folded account:system to the current managed account in selectSessionDisplayProviderId', () => {
    const managed = {
      id: 'account:managed-team',
      authentication: 'official' as const,
      subscription: true as const,
      current: true
    }
    const api = { id: `ccs-${'d'.repeat(64)}`, authentication: 'api' as const, current: false }
    expect(
      selectSessionDisplayProviderId({
        effectiveProviderId: 'account:system',
        providers: [managed, api],
        nativeAccountKind: 'account',
        nativeAccountId: 'system'
      })
    ).toBe('account:managed-team')
    expect(
      selectSessionDisplayProviderId({
        effectiveProviderId: 'account:system',
        providers: [managed, api]
      })
    ).toBe('account:managed-team')
  })

  it('names a direct Grok or DeepSeek browse instead of the open chat provider', () => {
    expect(
      browsedSourceLabel({
        sourceBrowse: { app: 'grok' },
        selectedClient: 'grok',
        providerLabel: 'ChatGPT',
        fallback: 'Client configuration'
      })
    ).toBe('Grok')
    expect(
      browsedSourceLabel({
        sourceBrowse: { app: 'dsh' },
        selectedClient: 'dsh',
        providerLabel: 'ChatGPT',
        fallback: 'Client configuration'
      })
    ).toBe('DeepSeek Harness')
    expect(
      browsedSourceLabel({
        sourceBrowse: null,
        providerLabel: 'ChatGPT',
        fallback: 'Client configuration'
      })
    ).toBe('ChatGPT')
    expect(
      browsedSourceLabel({
        sourceBrowse: { app: 'grok' },
        browsedProviderName: 'xAI API',
        selectedClient: 'grok',
        providerLabel: 'ChatGPT',
        fallback: 'Client configuration'
      })
    ).toBe('xAI API')
  })
})

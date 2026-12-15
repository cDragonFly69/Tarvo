import { describe, expect, it } from 'vitest'
import {
  isProviderAccountAuth,
  isProviderApiAuth,
  selectSessionDisplayProviderId
} from './provider-auth-mode'

describe('provider-auth-mode', () => {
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
})

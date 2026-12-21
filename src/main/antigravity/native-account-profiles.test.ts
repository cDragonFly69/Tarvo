import { describe, expect, it, vi } from 'vitest'
import {
  readGoogleIdentityClaims,
  type AntigravityCredentialIdentity
} from './native-credential-codec'
import { credential, harness, refreshedWithoutIdToken } from './native-account-test-fixtures'

const photo = 'https://lh3.googleusercontent.com/a/example-photo=s96-c'
const identity = {
  issuer: 'https://accounts.google.com' as const,
  subject: 'a',
  email: 'a@example.invalid',
  avatarUrl: photo
}

describe('Google account profile boundaries', () => {
  it('does not treat an expired photo snapshot as an authentication failure', async () => {
    const h = harness(credential('a').replace('2030-01-01', '2020-01-01'))
    await h.service.addCurrentAccount()
    const state = await h.service.listAccounts({ refreshProfiles: true })
    expect(state.accounts[0]).not.toHaveProperty('avatarError')
    expect(h.lookupIdentity).not.toHaveBeenCalled()
  })
  it('accepts HTTPS profile photos without credentials and preserves missing claims', () => {
    expect(readGoogleIdentityClaims({ sub: 'a', picture: photo })?.avatarUrl).toBe(photo)
    expect(readGoogleIdentityClaims({ sub: 'a' })).not.toHaveProperty('avatarUrl')
    for (const picture of [
      'http://example.invalid/a.png',
      'javascript:alert(1)',
      'data:image/png;base64,AA==',
      'https://user:secret@example.invalid/a.png',
      'x'.repeat(2049)
    ]) {
      expect(readGoogleIdentityClaims({ sub: 'a', picture })?.avatarUrl).toBeNull()
    }
  })

  it('enriches old snapshots once and keeps the photo when agy drops ID claims', async () => {
    const h = harness()
    await h.service.addCurrentAccount({ select: true })
    const before = h.getVault().accounts[0].credentials
    h.lookupIdentity.mockResolvedValue(identity)
    const [first, second] = await Promise.all([
      h.service.listAccounts({ refreshProfiles: true }),
      h.service.listAccounts({ refreshProfiles: true })
    ])
    expect(first).toEqual(second)
    expect(first.accounts[0].avatarUrl).toBe(photo)
    expect(first.currentAccount?.avatarUrl).toBe(photo)
    expect(h.lookupIdentity).toHaveBeenCalledTimes(1)
    expect(h.getVault().accounts[0].credentials).toBe(before)
    h.setNative(refreshedWithoutIdToken(2))
    expect((await h.service.listAccounts()).accounts[0].avatarUrl).toBe(photo)
    expect(JSON.stringify(first)).not.toContain('synthetic-1')
  })

  it('refuses another subject and exposes failure without losing the existing photo', async () => {
    const h = harness()
    await h.service.addCurrentAccount()
    await h.store.write({
      ...h.getVault(),
      accounts: h.getVault().accounts.map((account) => ({ ...account, avatarUrl: photo }))
    })
    h.lookupIdentity.mockResolvedValue({
      ...identity,
      subject: 'someone-else',
      avatarUrl: 'https://lh3.googleusercontent.com/a/wrong'
    })
    const state = await h.service.listAccounts({ refreshProfiles: true })
    expect(state.accounts[0]).toMatchObject({
      avatarUrl: photo,
      avatarError: 'Google returned a profile for a different account; the photo was not saved.'
    })
    expect(h.getVault().accounts[0]).not.toHaveProperty('avatarError')
    await h.service.listAccounts({ refreshProfiles: true })
    expect(h.lookupIdentity).toHaveBeenCalledTimes(1)
  })

  it('does not block account changes or resurrect an account after a delayed profile lookup', async () => {
    const h = harness()
    const first = await h.service.addCurrentAccount({ select: true })
    const deferred = Promise.withResolvers<AntigravityCredentialIdentity>()
    h.lookupIdentity.mockReturnValue(deferred.promise)
    const reading = h.service.listAccounts({ refreshProfiles: true })
    await vi.waitFor(() => expect(h.lookupIdentity).toHaveBeenCalledTimes(1))
    h.setNative(credential('b', 2))
    const second = await h.service.addCurrentAccount({ select: true })
    await h.service.removeAccount(first.activeAccountId!)
    deferred.resolve(identity)
    const state = await reading
    expect(state.selectedAccountId).toBe(second.activeAccountId)
    expect(state.accounts.map((account) => account.subject)).toEqual(['b'])
    expect(state.accounts[0].avatarUrl).toBeUndefined()
  })
})

import { expect, it, vi } from 'vitest'
import { AntigravityAccountService } from './native-account-service'
import { harness, refreshedWithoutIdToken } from './native-account-test-fixtures'

vi.mock('./google-userinfo-identity', () => ({
  fetchGoogleIdentity: () => {
    throw new Error('The synthetic test must not call Google.')
  }
}))

const accountChanged = 'The native Antigravity account changed'

it.each([
  { lookupSubject: 'a', isSelectedAccount: true },
  { lookupSubject: 'another-account', isSelectedAccount: false }
])(
  'retries the same rewritten login after a temporary failure and respects subject $lookupSubject',
  async ({ lookupSubject, isSelectedAccount }) => {
    const h = harness()
    let now = 1_800_000_000_000
    const service = new AntigravityAccountService(h.store, h.backend, () => now, h.lookupIdentity)
    const { selectedAccountId } = await service.addCurrentAccount({ select: true })
    expect(selectedAccountId).not.toBeNull()
    const before = h.getVault()
    vi.mocked(h.store.write).mockClear()
    const rotated = refreshedWithoutIdToken(2, 'fixture-new-refresh-grant')
    h.setNative(rotated)
    h.lookupIdentity.mockRejectedValueOnce(new Error('synthetic offline')).mockResolvedValue({
      issuer: 'https://accounts.google.com',
      subject: lookupSubject,
      email: null
    })

    await expect(service.prepareForLaunch()).rejects.toThrow(accountChanged)
    now += 29_999
    await expect(service.prepareForLaunch()).rejects.toThrow(accountChanged)
    expect(h.lookupIdentity).toHaveBeenCalledTimes(1)
    expect(h.getVault()).toEqual(before)

    now += 1
    const checkLaunch = async () => {
      await (isSelectedAccount
        ? expect(service.prepareForLaunch()).resolves.toBeUndefined()
        : expect(service.prepareForLaunch()).rejects.toThrow(accountChanged))
    }
    await checkLaunch()
    expect(h.lookupIdentity.mock.calls).toEqual([['synthetic-2'], ['synthetic-2']])

    now += 60_000
    await checkLaunch()
    expect(h.lookupIdentity).toHaveBeenCalledTimes(2)
    expect(await service.listAccounts()).toMatchObject({
      selectedAccountId,
      activeAccountId: isSelectedAccount ? selectedAccountId : null,
      currentAccount: { subject: lookupSubject, identityKnown: true }
    })
    expect(h.getVault().accounts[0]?.credentials).toBe(
      isSelectedAccount ? rotated : before.accounts[0]?.credentials
    )
    expect(h.store.write).toHaveBeenCalledTimes(isSelectedAccount ? 1 : 0)
    expect(h.backend.write).not.toHaveBeenCalled()
    expect(h.getNative()).toBe(rotated)
  }
)

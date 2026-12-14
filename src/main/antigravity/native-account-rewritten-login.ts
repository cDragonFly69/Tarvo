import type {
  AntigravityCredentialIdentity,
  AntigravityNativeCredential
} from './native-credential-codec'
import type { StoredAntigravityAccount } from './native-account-store'

type LookupIdentity = (accessToken: string) => Promise<AntigravityCredentialIdentity>
type CachedLookup = {
  accessToken: string
  identity: Promise<AntigravityCredentialIdentity | null>
  retryAt: number | null
}

const FAILED_IDENTITY_RETRY_MS = 30_000

/** agy can rewrite its login with a new refresh token and no id_token (e.g. after a long run), so
 *  no saved snapshot matches it; Google's userinfo names the account so the snapshot can follow. */
export class AntigravityRewrittenLoginIdentity {
  // Keep verified claims and coalesce concurrent lookups for this token.
  private last: CachedLookup | null = null

  constructor(
    private readonly lookup: () => LookupIdentity,
    private readonly now: () => number
  ) {}

  async identify(
    current: AntigravityNativeCredential | null,
    accounts: readonly StoredAntigravityAccount[],
    matches: (account: StoredAntigravityAccount, current: AntigravityNativeCredential) => boolean
  ): Promise<AntigravityNativeCredential | null> {
    if (
      !current ||
      current.identity ||
      !accounts.some((account) => account.subject) ||
      accounts.some((account) => matches(account, current))
    ) {
      return current
    }
    let attempt = this.last
    if (
      !attempt ||
      attempt.accessToken !== current.accessToken ||
      (attempt.retryAt !== null && this.now() >= attempt.retryAt)
    ) {
      const next: CachedLookup = {
        accessToken: current.accessToken,
        // Retry on the next eligible read, not on a timer or during this call.
        identity: this.lookup()(current.accessToken).catch(() => {
          next.retryAt = this.now() + FAILED_IDENTITY_RETRY_MS
          return null
        }),
        retryAt: null
      }
      this.last = next
      attempt = next
    }
    const identity = await attempt.identity
    return identity ? { ...current, identity } : current
  }
}

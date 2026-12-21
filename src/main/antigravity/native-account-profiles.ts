import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import { normalizeProfileAvatarUrl } from '../../shared/tavro-profiles/profile-avatar-url'
import type {
  AntigravityCredentialIdentity,
  AntigravityNativeCredential
} from './native-credential-codec'
import type { AntigravityAccountVault, StoredAntigravityAccount } from './native-account-store'

const PROFILE_FRESH_MS = 24 * 60 * 60_000
const PROFILE_RETRY_MS = 60_000
const PROFILE_CONCURRENCY = 2

type ProfileResult =
  | { avatarUrl: string | null; error?: never }
  | { error: string; avatarUrl?: never }
export type AntigravityAccountProfile = {
  account: StoredAntigravityAccount
  result: ProfileResult
}

export function applyAntigravityAccountProfiles(
  vault: AntigravityAccountVault,
  profiles: readonly AntigravityAccountProfile[]
) {
  const byId = new Map(profiles.map((profile) => [profile.account.id, profile]))
  const errors = new Map<string, string>()
  let changed = false
  const accounts = vault.accounts.map((account) => {
    const profile = byId.get(account.id)
    if (
      !profile ||
      account.credentials !== profile.account.credentials ||
      account.subject !== profile.account.subject
    ) {
      return account
    }
    if (profile.result.error !== undefined) {
      errors.set(account.id, profile.result.error)
      return account
    }
    if (account.avatarUrl === profile.result.avatarUrl) {
      return account
    }
    changed = true
    return { ...account, avatarUrl: profile.result.avatarUrl }
  })
  return { vault: changed ? { ...vault, accounts } : vault, errors }
}

export function attachAntigravityAvatarErrors(
  state: AntigravityAccountState,
  errors: ReadonlyMap<string, string>
): AntigravityAccountState {
  if (errors.size === 0) {
    return state
  }
  return {
    ...state,
    accounts: state.accounts.map((account) => {
      const avatarError = errors.get(account.id)
      return avatarError ? { ...account, avatarError } : account
    })
  }
}

/** Optional profile reads never change credentials or delay the account mutation queue. */
export class AntigravityAccountProfiles {
  private readonly cache = new Map<
    string,
    {
      credentials: string
      expiresAt: number
      result: Promise<ProfileResult>
    }
  >()

  constructor(
    private readonly parse: (contents: string) => AntigravityNativeCredential,
    private readonly lookup: (accessToken: string) => Promise<AntigravityCredentialIdentity>,
    private readonly now: () => number
  ) {}

  async read(accounts: readonly StoredAntigravityAccount[]): Promise<AntigravityAccountProfile[]> {
    const ids = new Set(accounts.map((account) => account.id))
    for (const id of this.cache.keys()) {
      if (!ids.has(id)) {
        this.cache.delete(id)
      }
    }
    const known = accounts.filter((account) => account.subject)
    const results: AntigravityAccountProfile[] = []
    for (let offset = 0; offset < known.length; offset += PROFILE_CONCURRENCY) {
      results.push(
        ...(await Promise.all(
          known
            .slice(offset, offset + PROFILE_CONCURRENCY)
            .map(async (account) => ({ account, result: await this.readAccount(account) }))
        ))
      )
    }
    return results
  }

  private readAccount(account: StoredAntigravityAccount): Promise<ProfileResult> {
    const cached = this.cache.get(account.id)
    if (cached?.credentials === account.credentials && this.now() < cached.expiresAt) {
      return cached.result
    }
    const entry = {
      credentials: account.credentials,
      expiresAt: Infinity,
      result: Promise.resolve().then(async (): Promise<ProfileResult> => {
        try {
          const credential = this.parse(account.credentials)
          // Only agy can refresh this grant. An expired snapshot cannot refresh an optional photo.
          if (
            credential.accessTokenExpiresAt !== undefined &&
            credential.accessTokenExpiresAt <= this.now()
          ) {
            return { avatarUrl: account.avatarUrl ?? null }
          }
          const identity = await this.lookup(credential.accessToken)
          if (identity.subject !== account.subject) {
            throw new Error(
              'Google returned a profile for a different account; the photo was not saved.'
            )
          }
          entry.expiresAt = this.now() + PROFILE_FRESH_MS
          return { avatarUrl: normalizeProfileAvatarUrl(identity.avatarUrl) ?? null }
        } catch (cause) {
          entry.expiresAt = this.now() + PROFILE_RETRY_MS
          return {
            error:
              cause instanceof Error ? cause.message : 'Google profile photo could not be updated.'
          }
        }
      })
    }
    this.cache.set(account.id, entry)
    return entry.result
  }
}

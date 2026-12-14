import { randomUUID } from 'node:crypto'
import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  parseAntigravityNativeCredential,
  type AntigravityNativeCredential
} from './native-credential-codec'
import { fetchGoogleIdentity } from './google-userinfo-identity'
import { AntigravityRewrittenLoginIdentity } from './native-account-rewritten-login'
import {
  AntigravityAccountProfiles,
  applyAntigravityAccountProfiles,
  attachAntigravityAvatarErrors
} from './native-account-profiles'
import {
  extractAntigravityGatewayCredentials,
  matchesAntigravityAccount,
  type AntigravityGatewayOAuthCredential
} from './native-account-gateway-credentials'
import { projectAntigravityAccountState } from './native-account-state'
import type {
  AntigravityAccountStore,
  AntigravityAccountVault,
  StoredAntigravityAccount
} from './native-account-store'

export type AntigravityCredentialBackend = {
  parse?(contents: string): AntigravityNativeCredential
  read(): Promise<AntigravityNativeCredential | null>
  write(contents: string, expected: string | null): Promise<void>
}

export class AntigravityAccountService {
  private mutation: Promise<unknown> = Promise.resolve()
  private readonly rewrittenLogins = new AntigravityRewrittenLoginIdentity(
    () => this.lookupIdentity,
    () => this.now()
  )
  private readonly profiles = new AntigravityAccountProfiles(
    (contents) => (this.backend.parse ?? parseAntigravityNativeCredential)(contents),
    (accessToken) => this.lookupIdentity(accessToken),
    () => this.now()
  )

  constructor(
    private readonly store: AntigravityAccountStore,
    private readonly backend: AntigravityCredentialBackend,
    private readonly now: () => number = Date.now,
    private readonly lookupIdentity = fetchGoogleIdentity
  ) {}

  async listAccounts({ refreshProfiles = false } = {}): Promise<AntigravityAccountState> {
    const snapshot = await this.serialize(() => this.reconcile())
    if (!refreshProfiles) {
      return this.state(snapshot)
    }
    const profiles = await this.profiles.read(snapshot.vault.accounts)
    const preview = applyAntigravityAccountProfiles(snapshot.vault, profiles)
    if (preview.vault === snapshot.vault) {
      return attachAntigravityAvatarErrors(await this.state(snapshot), preview.errors)
    }
    return this.serialize(async () => {
      const latest = await this.reconcile()
      const { vault, errors } = applyAntigravityAccountProfiles(latest.vault, profiles)
      if (vault !== latest.vault) {
        await this.store.write(vault)
      }
      return attachAntigravityAvatarErrors(await this.state({ ...latest, vault }), errors)
    })
  }

  addCurrentAccount(
    options: { select?: boolean; signal?: AbortSignal } = {}
  ): Promise<AntigravityAccountState> {
    return this.serialize(async () => {
      options.signal?.throwIfAborted()
      const { vault, current } = await this.reconcile()
      options.signal?.throwIfAborted()
      if (!current) {
        throw new Error('Sign in with agy on this execution host, then save the current account.')
      }
      const saved = vault.accounts.find((entry) => this.matches(entry, current))
      if (saved && !options.select) {
        return this.state({ vault, current })
      }
      const identity =
        current.identity ??
        (saved?.subject
          ? {
              issuer: 'https://accounts.google.com',
              subject: saved.subject,
              email: saved.email,
              avatarUrl: saved.avatarUrl
            }
          : await this.lookupIdentity(current.accessToken))
      options.signal?.throwIfAborted()
      const identified = { ...current, identity }
      const latest = await this.store.read()
      let account = latest.accounts.find((entry) => this.matches(entry, identified))
      if (!account) {
        const timestamp = this.now()
        account = {
          id: randomUUID(),
          email: identity.email,
          subject: identity.subject,
          ...(identity.avatarUrl !== undefined ? { avatarUrl: identity.avatarUrl } : {}),
          authMethod: current.authMethod,
          credentials: current.contents,
          createdAt: timestamp,
          updatedAt: timestamp
        }
        latest.accounts.push(account)
      }
      this.updateSnapshot(latest, identified)
      if (options.select) {
        latest.selectedAccountId = account.id
      }
      if ((await this.backend.read())?.contents !== current.contents) {
        throw new Error('The native Antigravity account changed. Save the current account again.')
      }
      options.signal?.throwIfAborted()
      await this.store.write(latest)
      return this.state({ vault: latest, current: identified })
    })
  }

  /** `switched` runs once agy holds another login than before and the switch is saved. */
  selectAccount(id: string, switched?: () => void): Promise<AntigravityAccountState> {
    return this.serialize(async () => {
      const { vault, current } = await this.reconcile(id)
      const selected = vault.accounts.find((account) => account.id === id)
      if (!selected) {
        throw new Error('Antigravity account was not found.')
      }
      const switching = !current || !this.matches(selected, current)
      if (switching) {
        await this.backend.write(selected.credentials, current?.contents ?? null)
      }
      const readback = await this.backend.read()
      if (!readback || !this.matches(selected, readback)) {
        throw new Error(
          'Antigravity account switching could not be verified; refresh before retrying.'
        )
      }
      const latest = await this.store.read()
      if (
        !latest.accounts.some((account) => account.id === id && this.matches(account, readback))
      ) {
        throw new Error('Antigravity snapshots changed during selection; refresh before retrying.')
      }
      latest.selectedAccountId = id
      this.updateSnapshot(latest, readback)
      await this.store.write(latest)
      if (switching) {
        switched?.()
      }
      return this.state({ vault: latest, current: readback })
    })
  }

  removeAccount(id: string): Promise<AntigravityAccountState> {
    return this.serialize(async () => {
      const { vault, current } = await this.reconcile()
      const account = vault.accounts.find((entry) => entry.id === id)
      if (!account) {
        throw new Error('Antigravity account was not found.')
      }
      if (current && this.matches(account, current)) {
        throw new Error('Switch agy to another account before removing the one it is signed in to.')
      }
      vault.accounts = vault.accounts.filter((entry) => entry.id !== id)
      // Only Tavro's snapshot goes; agy keeps its own login, so a removed selection must stop gating launches.
      if (vault.selectedAccountId === id) {
        vault.selectedAccountId = null
      }
      await this.store.write(vault)
      return this.state({ vault, current })
    })
  }

  prepareForLaunch(): Promise<void> {
    return this.serialize(async () => {
      const { vault, current } = await this.reconcile()
      if (!vault.selectedAccountId) {
        return
      }
      const selected = vault.accounts.find((account) => account.id === vault.selectedAccountId)
      if (!selected || !current || !this.matches(selected, current)) {
        throw new Error(
          'The native Antigravity account changed. Select the account again in Accounts before launching agy.'
        )
      }
    })
  }

  async withSavedAccountCredential<T>(
    id: string,
    signal: AbortSignal,
    operation: (credential: AntigravityNativeCredential) => Promise<{ value: T; contents: string }>
  ): Promise<T> {
    const snapshot = await this.serialize(() => this.store.read())
    const account = snapshot.accounts.find((entry) => entry.id === id)
    if (!account) {
      throw new Error('Antigravity account was not found.')
    }
    const parse = this.backend.parse ?? parseAntigravityNativeCredential
    signal.throwIfAborted()
    const result = await operation(parse(account.credentials))
    signal.throwIfAborted()
    return this.serialize(async () => {
      const latest = await this.store.read()
      const saved = latest.accounts.find((entry) => entry.id === id)
      if (
        !saved ||
        saved.credentials !== account.credentials ||
        latest.selectedAccountId !== snapshot.selectedAccountId
      ) {
        throw new Error('Antigravity accounts changed during quota refresh; refresh again.')
      }
      if (!this.matches(saved, parse(result.contents))) {
        throw new Error('The refreshed Antigravity credential belongs to a different account.')
      }
      signal.throwIfAborted()
      if (result.contents !== saved.credentials) {
        // Only the encrypted snapshot changes; never replace the host's selected login.
        await this.store.write({
          ...latest,
          accounts: latest.accounts.map((entry) =>
            entry.id === id
              ? { ...entry, credentials: result.contents, updatedAt: this.now() }
              : entry
          )
        })
      }
      return result.value
    })
  }

  private matches(
    account: StoredAntigravityAccount,
    current: AntigravityNativeCredential
  ): boolean {
    return matchesAntigravityAccount(account, current, this.backend.parse)
  }

  private async reconcile(selectedId?: string) {
    const current = await this.rewrittenLogins.identify(
      await this.backend.read(),
      (await this.store.read()).accounts,
      (account, login) => this.matches(account, login)
    )
    // Re-read after native I/O so a delayed read never restores an older vault.
    const vault = await this.store.read()
    if (selectedId !== undefined) {
      const selected = vault.accounts.find((account) => account.id === selectedId)
      if (!selected) {
        throw new Error('Antigravity account was not found.')
      }
      const parseCredential = this.backend.parse ?? parseAntigravityNativeCredential
      parseCredential(selected.credentials)
    }
    if (current && this.updateSnapshot(vault, current)) {
      await this.store.write(vault)
    }
    return { vault, current }
  }

  private updateSnapshot(
    vault: AntigravityAccountVault,
    current: AntigravityNativeCredential
  ): boolean {
    const account = vault.accounts.find((entry) => this.matches(entry, current))
    const avatarUrl = current.identity?.avatarUrl
    if (
      !account ||
      (account.credentials === current.contents &&
        (avatarUrl === undefined || account.avatarUrl !== undefined))
    ) {
      return false
    }
    account.credentials = current.contents
    account.email = current.identity?.email ?? account.email
    if (avatarUrl !== undefined) {
      account.avatarUrl = avatarUrl
    }
    account.updatedAt = this.now()
    return true
  }

  private async state(snapshot: {
    vault: AntigravityAccountVault
    current: AntigravityNativeCredential | null
  }): Promise<AntigravityAccountState> {
    const { vault, current } = snapshot
    const active = current
      ? vault.accounts.find((entry) => this.matches(entry, current))
      : undefined
    return projectAntigravityAccountState(vault, current, active)
  }

  /** Main-process only: returns decrypted OAuth tokens for local CLIProxyAPI gateway sync. */
  async readGatewayOAuthCredentials(): Promise<AntigravityGatewayOAuthCredential[]> {
    const { vault, current } = await this.serialize(() => this.reconcile())
    return extractAntigravityGatewayCredentials(
      vault,
      current,
      (account, login) => this.matches(account, login),
      this.backend.parse
    )
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.mutation.then(operation, operation)
    this.mutation = next.catch(() => undefined)
    return next
  }
}

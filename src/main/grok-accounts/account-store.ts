import { dirname, join } from 'node:path'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type {
  GrokManagedAccount,
  GrokManagedAccountSummary,
  GrokRateLimitAccountsState,
  GrokSystemDefaultIdentity
} from '../../shared/agent-accounts/grok/grok-managed-accounts'
import {
  getManagedAccountDisplayName,
  normalizeManagedAccountDisplayName,
  withManagedAccountDisplayName
} from '../../shared/agent-accounts/managed-account-display-names'
import { readGrokAuthFileIdentity } from './auth-file'
import {
  assertOwnedGrokAccountHome,
  grokAccountHomePath,
  readAuthFileText,
  removeGrokAccountHome,
  systemGrokAuthPath,
  systemGrokHomePath,
  writeFileAtomicallyOwnerOnly
} from './managed-home'

export type GrokAccountSettings = Pick<
  GlobalSettings,
  'grokManagedAccounts' | 'activeGrokManagedAccountId' | 'managedAccountDisplayNames'
>

export type GrokAccountStore = {
  getSettings: () => GrokAccountSettings
  updateSettings: (
    patch: Partial<GrokAccountSettings>,
    options?: { notifyListeners?: boolean }
  ) => unknown
}

type GrokSignedInAccount = {
  accountId: string
  managedHomePath: string
  email: string
  userId: string | null
  teamId: string | null
  now?: number
}

type GrokAccountStoreOptions = {
  /** Override for tests; defaults to the app's userData path. */
  userDataPath?: string
  /** Override for tests; defaults to the host's HOME/GROK_HOME. */
  systemHomePath?: () => string
}

export class GrokAccountStoreState {
  // Sign-ins and removals change folders and settings together, so they run one at a time.
  private accountChanges: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly store: GrokAccountStore,
    private readonly options: GrokAccountStoreOptions = {}
  ) {}

  private inOrder<T>(change: () => Promise<T>): Promise<T> {
    const run = this.accountChanges.then(change)
    this.accountChanges = run.catch(() => {})
    return run
  }

  private get userDataPath(): string | undefined {
    return this.options.userDataPath
  }

  private systemHome(): string {
    return this.options.systemHomePath ? this.options.systemHomePath() : systemGrokHomePath()
  }

  async listAccounts(): Promise<GrokRateLimitAccountsState> {
    const settings = this.store.getSettings()
    const accounts = await Promise.all(
      settings.grokManagedAccounts.map((account) => this.summarize(account, settings))
    )
    accounts.sort((a, b) => b.updatedAt - a.updatedAt)
    return {
      accounts,
      activeAccountId: settings.activeGrokManagedAccountId ?? null,
      systemDefault: await this.readSystemDefault()
    }
  }

  async readSystemDefault(): Promise<GrokSystemDefaultIdentity> {
    const home = this.systemHome()
    const snapshot = await readGrokAuthFileIdentity(home)
    if (snapshot.kind !== 'ok') {
      return { hasAuth: false, email: null, userId: null, teamId: null, tokenFresh: false }
    }
    return {
      hasAuth: true,
      email: snapshot.identity.email,
      userId: snapshot.identity.userId,
      teamId: snapshot.identity.teamId,
      tokenFresh: snapshot.identity.tokenFresh
    }
  }

  private async summarize(
    account: GrokManagedAccount,
    settings: GrokAccountSettings
  ): Promise<GrokManagedAccountSummary> {
    const snapshot = await readGrokAuthFileIdentity(account.managedHomePath)
    const displayName = getManagedAccountDisplayName(
      settings.managedAccountDisplayNames,
      'grok',
      account.id
    )
    const base: GrokManagedAccountSummary = {
      id: account.id,
      email: account.email,
      displayName,
      userId: account.userId,
      teamId: account.teamId,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
      lastAuthenticatedAt: account.lastAuthenticatedAt
    }
    if (snapshot.kind !== 'ok') {
      return { ...base, needsSignIn: true }
    }
    return {
      ...base,
      tokenExpired: snapshot.identity.tokenFresh ? undefined : true,
      expiresAtMs: snapshot.identity.expiresAtMs
    }
  }

  /** Finds a saved account whose login is the same email+team, ignoring its own id. */
  findDuplicate(
    accounts: readonly GrokManagedAccount[],
    email: string,
    excludeId?: string
  ): string | null {
    const normalized = email.trim().toLowerCase()
    if (!normalized) {
      return null
    }
    const match = accounts.find(
      (account) => account.id !== excludeId && account.email.trim().toLowerCase() === normalized
    )
    return match?.id ?? null
  }

  requireAccount(accountId: string): GrokManagedAccount {
    const account = this.store
      .getSettings()
      .grokManagedAccounts.find((entry) => entry.id === accountId)
    if (!account) {
      throw new Error('That Grok account no longer exists.')
    }
    return account
  }

  async rename(accountId: string, displayName: string | null): Promise<GrokRateLimitAccountsState> {
    this.requireAccount(accountId)
    const normalized = normalizeManagedAccountDisplayName(displayName)
    const settings = this.store.getSettings()
    const names = withManagedAccountDisplayName(
      settings.managedAccountDisplayNames,
      'grok',
      accountId,
      normalized
    )
    if (names) {
      this.store.updateSettings({ managedAccountDisplayNames: names })
    }
    return this.listAccounts()
  }

  /** Saves the selection before returning, so what reads it next sees the new account. */
  select(accountId: string | null): void {
    if (accountId !== null) {
      this.requireAccount(accountId)
    }
    this.store.updateSettings({ activeGrokManagedAccountId: accountId })
  }

  remove(accountId: string): Promise<void> {
    return this.inOrder(() => this.removeNow(accountId))
  }

  private async removeNow(accountId: string): Promise<void> {
    this.requireAccount(accountId)
    const settings = this.store.getSettings()
    const nextAccounts = settings.grokManagedAccounts.filter((entry) => entry.id !== accountId)
    const names = withManagedAccountDisplayName(
      settings.managedAccountDisplayNames,
      'grok',
      accountId,
      null
    )
    const nextActive =
      settings.activeGrokManagedAccountId === accountId ? null : settings.activeGrokManagedAccountId
    this.store.updateSettings({
      grokManagedAccounts: nextAccounts,
      activeGrokManagedAccountId: nextActive,
      ...(names ? { managedAccountDisplayNames: names } : {})
    })
    try {
      await removeGrokAccountHome(accountId, this.userDataPath)
    } catch (error) {
      console.warn('[grok-accounts] Could not remove account folder:', error)
    }
  }

  /** Writes a freshly signed-in account, replacing the same-email slot instead of duplicating. */
  upsertFromLogin(args: GrokSignedInAccount): Promise<GrokManagedAccount> {
    return this.inOrder(() => this.upsertNow(args))
  }

  private async upsertNow(args: GrokSignedInAccount): Promise<GrokManagedAccount> {
    const now = args.now ?? Date.now()
    const accountId =
      this.findDuplicate(this.store.getSettings().grokManagedAccounts, args.email) ?? args.accountId
    // Adopt the freshly written auth folder under an existing slot's home so its login is current.
    const home = await assertOwnedGrokAccountHome(accountId, {
      userDataPath: this.userDataPath,
      create: true
    })
    if (args.managedHomePath !== home) {
      const source = await readAuthFileText(args.managedHomePath)
      if (source !== null) {
        await writeFileAtomicallyOwnerOnly(join(home, 'auth.json'), source)
      }
    }
    // Read again after the file work: a rename or switch may have been saved meanwhile.
    const accounts = this.store.getSettings().grokManagedAccounts
    const existing = accounts.find((entry) => entry.id === accountId)
    const saved: GrokManagedAccount = {
      id: accountId,
      createdAt: now,
      ...existing,
      email: args.email,
      userId: args.userId ?? existing?.userId ?? null,
      teamId: args.teamId ?? existing?.teamId ?? null,
      managedHomePath: home,
      updatedAt: now,
      lastAuthenticatedAt: now
    }
    this.store.updateSettings({
      grokManagedAccounts: existing
        ? accounts.map((entry) => (entry.id === accountId ? saved : entry))
        : [...accounts, saved],
      activeGrokManagedAccountId: accountId
    })
    return saved
  }

  expectedAccountDir(accountId: string): string {
    return dirname(grokAccountHomePath(accountId, this.userDataPath))
  }

  /** The home of the currently active managed account, or null when System default is active. */
  async activeManagedHome(): Promise<string | null> {
    const activeId = this.store.getSettings().activeGrokManagedAccountId
    if (!activeId) {
      return null
    }
    const account = this.store
      .getSettings()
      .grokManagedAccounts.find((entry) => entry.id === activeId)
    if (!account) {
      return null
    }
    try {
      // Re-check the saved folder on every read so a swapped symlink cannot become GROK_HOME.
      return await assertOwnedGrokAccountHome(account.id, { userDataPath: this.userDataPath })
    } catch (error) {
      console.warn('[grok-accounts] Ignoring an untrusted active Grok account folder:', error)
      return null
    }
  }

  /** Where a new managed account's home is created (used before the id is fully known). */
  expectedHomeFor(accountId: string): string {
    return grokAccountHomePath(accountId, this.userDataPath)
  }

  /** The system default auth file path (read-only for this store). */
  systemAuthPath(): string {
    return this.options.systemHomePath
      ? `${this.options.systemHomePath()}/auth.json`
      : systemGrokAuthPath()
  }
}

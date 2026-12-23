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

type GrokAccountStoreOptions = {
  /** Override for tests; defaults to the app's userData path. */
  userDataPath?: string
  /** Override for tests; defaults to the host's HOME/GROK_HOME. */
  systemHomePath?: () => string
}

export class GrokAccountStoreState {
  constructor(
    private readonly store: GrokAccountStore,
    private readonly options: GrokAccountStoreOptions = {}
  ) {}

  private get userDataPath(): string | undefined {
    return this.options.userDataPath
  }

  private systemHome(): string {
    return this.options.systemHomePath ? this.options.systemHomePath() : systemGrokHomePath()
  }

  listAccounts(): GrokRateLimitAccountsState {
    const settings = this.store.getSettings()
    const accounts = settings.grokManagedAccounts
      .map((account) => this.summarize(account, settings))
      .sort((a, b) => b.updatedAt - a.updatedAt)
    return {
      accounts,
      activeAccountId: settings.activeGrokManagedAccountId ?? null,
      systemDefault: this.readSystemDefault()
    }
  }

  readSystemDefault(): GrokSystemDefaultIdentity {
    const home = this.systemHome()
    const snapshot = readGrokAuthFileIdentity(home)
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

  private summarize(
    account: GrokManagedAccount,
    settings: GrokAccountSettings
  ): GrokManagedAccountSummary {
    const snapshot = readGrokAuthFileIdentity(account.managedHomePath)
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

  rename(accountId: string, displayName: string | null): GrokRateLimitAccountsState {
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

  select(accountId: string | null): GrokRateLimitAccountsState {
    if (accountId !== null) {
      this.requireAccount(accountId)
    }
    this.store.updateSettings({ activeGrokManagedAccountId: accountId })
    return this.listAccounts()
  }

  remove(accountId: string): GrokRateLimitAccountsState {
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
      removeGrokAccountHome(accountId, this.userDataPath)
    } catch (error) {
      console.warn('[grok-accounts] Could not remove account folder:', error)
    }
    return this.listAccounts()
  }

  /** Writes a freshly signed-in account, replacing the same-email slot instead of duplicating. */
  upsertFromLogin(args: {
    accountId: string
    managedHomePath: string
    email: string
    userId: string | null
    teamId: string | null
    now?: number
  }): GrokManagedAccount {
    const now = args.now ?? Date.now()
    const settings = this.store.getSettings()
    const duplicateId = this.findDuplicate(settings.grokManagedAccounts, args.email)
    if (duplicateId) {
      const existing = settings.grokManagedAccounts.find((entry) => entry.id === duplicateId)!
      // Adopt the freshly written auth folder under the existing slot's home so its login is current.
      const home = assertOwnedGrokAccountHome(existing.id, {
        userDataPath: this.userDataPath,
        create: true
      })
      if (args.managedHomePath !== home) {
        const source = readAuthFileText(args.managedHomePath)
        if (source !== null) {
          writeFileAtomicallyOwnerOnly(join(home, 'auth.json'), source)
        }
      }
      const updated: GrokManagedAccount = {
        ...existing,
        email: args.email,
        userId: args.userId ?? existing.userId,
        teamId: args.teamId ?? existing.teamId,
        managedHomePath: home,
        updatedAt: now,
        lastAuthenticatedAt: now
      }
      this.store.updateSettings({
        grokManagedAccounts: settings.grokManagedAccounts.map((entry) =>
          entry.id === duplicateId ? updated : entry
        ),
        activeGrokManagedAccountId: duplicateId
      })
      return updated
    }
    const home = assertOwnedGrokAccountHome(args.accountId, {
      userDataPath: this.userDataPath,
      create: true
    })
    if (args.managedHomePath !== home) {
      const source = readAuthFileText(args.managedHomePath)
      if (source !== null) {
        writeFileAtomicallyOwnerOnly(join(home, 'auth.json'), source)
      }
    }
    const created: GrokManagedAccount = {
      id: args.accountId,
      email: args.email,
      userId: args.userId,
      teamId: args.teamId,
      managedHomePath: home,
      createdAt: now,
      updatedAt: now,
      lastAuthenticatedAt: now
    }
    this.store.updateSettings({
      grokManagedAccounts: [...settings.grokManagedAccounts, created],
      activeGrokManagedAccountId: args.accountId
    })
    return created
  }

  expectedAccountDir(accountId: string): string {
    return dirname(grokAccountHomePath(accountId, this.userDataPath))
  }

  /** The home of the currently active managed account, or null when System default is active. */
  activeManagedHome(): string | null {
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
      return assertOwnedGrokAccountHome(account.id, { userDataPath: this.userDataPath })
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

import { randomUUID } from 'node:crypto'
import {
  GROK_CLI_DOCS_URL,
  GROK_CLI_INSTALL_COMMAND,
  type GrokAddAccountResult,
  type GrokLoginState,
  type GrokRateLimitAccountsState
} from '../../shared/agent-accounts/grok/grok-managed-accounts'
import type { RateLimitService } from '../rate-limits/service/rate-limit-service'
import { resolveExecutableCommandAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'
import { GrokAccountStoreState, type GrokAccountStore } from './account-store'
import {
  GrokCliMissingError,
  GrokLoginCancelledError,
  runGrokLoginSession,
  type GrokLoginSessionDeps
} from './login-session'
import { assertOwnedGrokAccountHome, removeGrokAccountHome } from './managed-home'
import { setActiveGrokAuthHome, setActiveGrokAuthHomeResolver } from './active-home'

export type GrokAccountServiceDeps = {
  store: GrokAccountStore
  rateLimits: Pick<RateLimitService, 'refreshGrok'>
  /** Override for tests. */
  userDataPath?: string
  systemHomePath?: () => string
  /** Resolves the `grok` executable; null when it is not installed. */
  resolveGrokCommand?: (command: string) => Promise<string | null>
  loginDeps?: Partial<GrokLoginSessionDeps>
  /** Opens the browser link the CLI printed; tests record it instead. */
  openAuthUrl?: (url: string) => void
}

type PendingLogin = {
  accountId: string
  cancelled: boolean
  cancelRun: (() => boolean) | null
}

export class GrokAccountService {
  private readonly state: GrokAccountStoreState
  private pending: PendingLogin | null = null
  private pendingState: GrokLoginState = { status: 'idle' }
  private readonly loginListeners = new Set<(state: GrokLoginState) => void>()
  private readonly selectionListeners = new Set<(committed: () => boolean) => void>()
  private selectionRevision = 0
  private authUrlOpener: ((url: string) => void) | null = null

  constructor(private readonly deps: GrokAccountServiceDeps) {
    this.state = new GrokAccountStoreState(deps.store, {
      userDataPath: deps.userDataPath,
      systemHomePath: deps.systemHomePath
    })
    // Read the saved selection live so a settings change from any path follows immediately.
    setActiveGrokAuthHomeResolver(() => this.state.activeManagedHome())
    void this.publishActiveHome()
  }

  /** The desktop supplies an opener for the browser sign-in link. */
  setAuthUrlOpener(opener: ((url: string) => void) | null): void {
    this.authUrlOpener = opener
  }

  /** Mirrors the saved selection into the process-wide active home readers use. */
  private async publishActiveHome(): Promise<void> {
    try {
      setActiveGrokAuthHome(await this.state.activeManagedHome())
    } catch (error) {
      console.warn('[grok-accounts] Could not resolve the active Grok account:', error)
    }
  }

  listAccounts(): Promise<GrokRateLimitAccountsState> {
    return this.state.listAccounts()
  }

  /** The active managed account's GROK_HOME, or null when the host's own login is active. */
  activeManagedHome(): Promise<string | null> {
    return this.state.activeManagedHome()
  }

  getLoginState(): GrokLoginState {
    return this.pendingState
  }

  onLoginStateChanged(listener: (state: GrokLoginState) => void): () => void {
    this.loginListeners.add(listener)
    return () => this.loginListeners.delete(listener)
  }

  /** Idle Grok chats should drop the previous account after a switch, the same way Claude does. */
  onSelectionApplied(listener: (committed: () => boolean) => void): () => void {
    this.selectionListeners.add(listener)
    return () => this.selectionListeners.delete(listener)
  }

  private notifySelectionApplied(): void {
    const revision = ++this.selectionRevision
    const committed = (): boolean => this.selectionRevision === revision
    for (const listener of this.selectionListeners) {
      listener(committed)
    }
  }

  private publishLoginState(next: GrokLoginState): void {
    this.pendingState = next
    for (const listener of this.loginListeners) {
      listener(next)
    }
  }

  async addAccount(): Promise<GrokAddAccountResult> {
    if (this.pending) {
      this.cancelLogin()
    }
    const accountId = randomUUID()
    const pending: PendingLogin = { accountId, cancelled: false, cancelRun: null }
    this.pending = pending
    this.publishLoginState({ status: 'running', progress: 'starting', authUrl: null })
    let home: string
    try {
      home = await assertOwnedGrokAccountHome(accountId, {
        userDataPath: this.deps.userDataPath,
        create: true
      })
    } catch (error) {
      if (this.pending === pending) {
        this.pending = null
        this.publishLoginState({ status: 'idle' })
      }
      throw error
    }

    try {
      const login = await runGrokLoginSession(
        home,
        {
          resolveCommand: this.deps.resolveGrokCommand ?? resolveGrokCommand,
          spawnProcess: this.deps.loginDeps?.spawnProcess,
          pollIntervalMs: this.deps.loginDeps?.pollIntervalMs,
          timeoutMs: this.deps.loginDeps?.timeoutMs
        },
        {
          setCancel: (cancel) => {
            pending.cancelRun = cancel
          },
          onAuthUrl: (url) => {
            this.publishLoginState({
              status: 'running',
              progress: 'waitingForBrowser',
              authUrl: url
            })
            const opener = this.authUrlOpener ?? this.deps.openAuthUrl
            opener?.(url)
          }
        },
        () => pending.cancelled
      )
      if (pending.cancelled) {
        await this.cleanupHome(accountId)
        this.publishLoginState({ status: 'idle' })
        return { outcome: 'cancelled', state: await this.listAccounts() }
      }
      // The login landed: a cancel from here on must not delete the folder being saved.
      this.pending = null
      const email = login.email?.trim() || `grok-${accountId.slice(0, 8)}@account.local`
      const saved = await this.state.upsertFromLogin({
        accountId,
        managedHomePath: home,
        email,
        userId: login.userId,
        teamId: login.teamId
      })
      if (saved.id !== accountId) {
        // The same email already had a slot; keep it and drop this attempt's folder.
        await this.cleanupHome(accountId)
      }
      await this.publishActiveHome()
      this.notifySelectionApplied()
      await this.refreshAfterMutation()
      this.publishLoginState({ status: 'idle' })
      return { outcome: 'added', state: await this.listAccounts() }
    } catch (error) {
      if (this.pending === pending) {
        this.pending = null
      }
      const wasCancelled = pending.cancelled || error instanceof GrokLoginCancelledError
      await this.cleanupHome(accountId)
      if (wasCancelled) {
        this.publishLoginState({ status: 'idle' })
        return { outcome: 'cancelled', state: await this.listAccounts() }
      }
      if (error instanceof GrokCliMissingError) {
        this.publishLoginState({ status: 'idle' })
        return {
          outcome: 'cliMissing',
          state: await this.listAccounts(),
          installCommand: GROK_CLI_INSTALL_COMMAND,
          docsUrl: GROK_CLI_DOCS_URL
        }
      }
      const message =
        error instanceof Error ? error.message : 'Grok sign-in failed. Please try again.'
      this.publishLoginState({ status: 'failed', error: message })
      return { outcome: 'failed', state: await this.listAccounts(), error: message }
    }
  }

  cancelLogin(): boolean {
    const pending = this.pending
    if (!pending) {
      return false
    }
    pending.cancelled = true
    // Reject the in-flight login before the folder goes, so the CLI cannot recreate it.
    const accepted = pending.cancelRun?.() ?? true
    void this.cleanupHome(pending.accountId)
    this.pending = null
    this.publishLoginState({ status: 'idle' })
    return accepted
  }

  private async cleanupHome(accountId: string): Promise<void> {
    try {
      await removeGrokAccountHome(accountId, this.deps.userDataPath)
    } catch (error) {
      console.warn('[grok-accounts] Could not clean up a cancelled Grok sign-in folder:', error)
    }
  }

  async selectAccount(accountId: string | null): Promise<GrokRateLimitAccountsState> {
    this.state.select(accountId)
    await this.publishActiveHome()
    this.notifySelectionApplied()
    await this.refreshAfterMutation()
    return this.listAccounts()
  }

  renameAccount(
    accountId: string,
    displayName: string | null
  ): Promise<GrokRateLimitAccountsState> {
    return this.state.rename(accountId, displayName)
  }

  async removeAccount(accountId: string): Promise<GrokRateLimitAccountsState> {
    const wasActive = this.deps.store.getSettings().activeGrokManagedAccountId === accountId
    await this.state.remove(accountId)
    await this.publishActiveHome()
    if (wasActive) {
      this.notifySelectionApplied()
    }
    await this.refreshAfterMutation()
    return this.listAccounts()
  }

  /** After a switch or add, quota must reflect the newly active login. */
  private async refreshAfterMutation(): Promise<void> {
    try {
      await this.deps.rateLimits.refreshGrok()
    } catch (error) {
      console.warn('[grok-accounts] Could not refresh Grok usage after an account change:', error)
    }
  }
}

/** Null means the CLI is missing, so the UI can show install guidance instead of an error. */
async function resolveGrokCommand(command: string): Promise<string | null> {
  return resolveExecutableCommandAsync(command)
}

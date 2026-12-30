import type { BrowserWindow } from 'electron'
import type {
  InactiveAccountUsage,
  ProviderRateLimits,
  RateLimitState
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  type ActiveRateLimitProvider,
  type InactiveCodexAccountInfo,
  type InternalRateLimitState,
  type CodexHomePathResolver,
  type KimiHomeResolver,
  type ClaudeAuthPreparationResolver,
  type OpenCodeGoRateLimitConfig,
  type MiniMaxRateLimitConfig,
  type ClaudeOAuthUsageEnabledResolver,
  type MuseUsageEnabledResolver,
  type AntigravityUsageEnabledResolver,
  type AntigravityUsageLaunchResolver,
  type AntigravityUsageAccountsResolver,
  type ZcodePlanRateLimitConfig,
  DEFAULT_POLL_MS
} from './service-types'
import type { NormalizedCodexAccountSelectionTarget } from '../../../shared/agent-accounts/codex/codex-selection-lane'
import type { NormalizedClaudeAccountSelectionTarget } from '../../claude-accounts/selection/runtime-selection'
import type { InactiveClaudeAccount } from '../providers/claude/claude-managed-account-usage'
import type { ClaudeRejectedToken } from '../providers/claude/claude-usage-fetch-options'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import { readGrokAuthSession, type GrokAuthReadResult } from '../providers/grok/grok-auth'

/** The account a Grok reading was started for: its folder, and the selection that chose it. */
export type GrokReadingScope = { generation: number; selection: string; key: string }

export abstract class RateLimitServiceState {
  protected state: InternalRateLimitState = {
    claude: null,
    codex: null,
    opencodeGo: null,
    kimi: null,
    minimax: null,
    grok: null,
    cursor: null,
    zcode: null,
    muse: null,
    antigravity: null
  }
  protected grokAuthConfigured = false
  /** The startup answer, which `getState` waits for so the first read already has it. */
  protected readonly startupGrokAuthRead = readGrokAuthSession().then((read) => {
    this.grokAuthConfigured = read.status === 'ok'
  })
  // Async Keychain/desktop DB probing belongs in fetch cycles, never synchronous construction.
  protected cursorAuthConfigured = false
  protected antigravityAuthConfigured = false
  protected openCodeGoApiKeyConfigured = false
  protected pollInterval: number = DEFAULT_POLL_MS
  protected timer: ReturnType<typeof setInterval> | null = null
  protected deferredStartupRefreshTimer: ReturnType<typeof setTimeout> | null = null
  // Coalesce focus/show/restore bursts into provider-throttled retries.
  protected lastActiveFailureRetryAtByProvider: Record<ActiveRateLimitProvider, number> = {
    claude: 0,
    codex: 0,
    'opencode-go': 0,
    kimi: 0,
    minimax: 0,
    grok: 0,
    cursor: 0,
    zcode: 0,
    muse: 0,
    antigravity: 0
  }
  // Failures increase activation backoff; success/unavailable resets it.
  protected activeFailureStreakByProvider: Record<ActiveRateLimitProvider, number> = {
    claude: 0,
    codex: 0,
    'opencode-go': 0,
    kimi: 0,
    minimax: 0,
    grok: 0,
    cursor: 0,
    zcode: 0,
    muse: 0,
    antigravity: 0
  }
  protected mainWindow: BrowserWindow | null = null
  /** Paired clients streaming usage (accounts.subscribe); headless hosts have no window to watch. */
  protected usageViewers = 0
  protected detachWindowListeners: (() => void) | null = null
  protected isFetching = false
  protected fullFetchQueued: { force: boolean } | null = null
  protected codexOnlyFetchQueued = false
  protected claudeOnlyFetchQueued = false
  protected grokOnlyFetchQueued = false
  protected antigravityOnlyFetchQueued = false
  protected activeFetchAbortControllers = new Set<AbortController>()
  protected fetchIdleResolvers: (() => void)[] = []
  protected codexFetchGeneration = 0
  protected claudeFetchGeneration = 0
  protected claudeUsageAbortController = new AbortController()
  protected antigravityFetchGeneration = 0
  protected antigravityUsageAbortController = new AbortController()
  protected activeAntigravityAccountId: string | null = null
  protected antigravityAccountUsageCache = new Map<string, ProviderRateLimits>()
  protected antigravityAccountsFetching = new Set<string>()
  protected lastInactiveAntigravityFetchAt = 0
  protected liveClaudeUsage: ProviderRateLimits | null = null
  // Why: cached display receipts cannot establish when the selected account was last checked.
  protected lastClaudeCheckCompletedAt: number | null = null
  // Capture account attribution once per cycle instead of rerunning auth preparation on every post.
  protected lastClaudeAuthSnapshot: {
    configDir: string | null
    home: string | undefined
    provenance: string
  } | null = null
  /** Where the applied host-runtime Claude/Codex readings were taken. */
  protected usageReadingAccounts: Partial<
    Record<'claude' | 'codex', { home: string; provenance: string }>
  > = {}
  protected opencodeFetchGeneration = 0
  protected minimaxFetchGeneration = 0
  protected zcodeFetchGeneration = 0
  protected lastOpencodeConfigHash = ''
  protected lastMiniMaxConfigHash = ''
  protected lastZcodeConfigHash = ''
  protected codexHomePathResolver: CodexHomePathResolver | null = null
  protected codexFetchTarget: NormalizedCodexAccountSelectionTarget = {
    runtime: 'host',
    wslDistro: null
  }
  // Runtime policy may change between cycles.
  protected kimiHomeResolver: KimiHomeResolver | null = null
  /** GROK_HOME of the active Grok account, or null for the host's own ~/.grok login. */
  protected grokHomeResolver: (() => Promise<string | null>) | null = null
  /** Which Grok account is selected now, answered from settings so an apply can check it at once. */
  protected grokSelectionResolver: (() => string) | null = null
  /** Bumped when the selected Grok account changes so an in-flight reading cannot publish later. */
  protected grokFetchGeneration = 0
  /** Account key whose reading may be shown. Null until a switch or a successful publish binds one. */
  protected grokBoundKey: string | null = null

  protected async grokAccountKey(): Promise<string> {
    try {
      return (await this.grokHomeResolver?.()) ?? ''
    } catch {
      return ''
    }
  }

  protected grokSelection(): string {
    return this.grokSelectionResolver?.() ?? ''
  }

  /** Reads the active Grok account's auth file (managed home when selected, else ~/.grok). */
  protected async readActiveGrokAccount(): Promise<{
    scope: GrokReadingScope
    auth: GrokAuthReadResult
  }> {
    await this.startupGrokAuthRead
    const generation = this.grokFetchGeneration
    const selection = this.grokSelection()
    const key = await this.grokAccountKey()
    const auth = await readGrokAuthSession({ grokHome: key || undefined })
    this.grokAuthConfigured = auth.status === 'ok'
    return { scope: { generation, selection, key }, auth }
  }

  protected claudeAuthPreparationResolver: ClaudeAuthPreparationResolver | null = null
  protected claudeFetchTarget: NormalizedClaudeAccountSelectionTarget = {
    runtime: 'host',
    wslDistro: null
  }
  protected openCodeGoConfigResolver: (() => OpenCodeGoRateLimitConfig) | null = null
  protected openCodeGoApiKeyResolver: (() => string | null | Promise<string | null>) | null = null
  protected miniMaxConfigResolver:
    | (() => MiniMaxRateLimitConfig | Promise<MiniMaxRateLimitConfig>)
    | null = null
  protected zcodePlanConfigResolver:
    | (() => ZcodePlanRateLimitConfig | Promise<ZcodePlanRateLimitConfig>)
    | null = null
  protected claudeOAuthUsageEnabledResolver: ClaudeOAuthUsageEnabledResolver | null = null
  protected museUsageEnabledResolver: MuseUsageEnabledResolver | null = null
  protected antigravityUsageEnabledResolver: AntigravityUsageEnabledResolver | null = null
  protected antigravityUsageLaunchResolver: AntigravityUsageLaunchResolver | null = null
  protected antigravityUsageAccountsResolver: AntigravityUsageAccountsResolver | null = null
  protected inactiveClaudeAccountsResolver: (() => InactiveClaudeAccount[]) | null = null
  protected inactiveCodexAccountsResolver: (() => InactiveCodexAccountInfo[]) | null = null
  protected networkProxySettingsResolver: (() => NetworkProxySettings) | null = null
  protected inactiveClaudeCache = new Map<string, ProviderRateLimits>()
  protected inactiveCodexCache = new Map<string, ProviderRateLimits>()
  protected inactiveClaudeFetching = new Set<string>()
  protected inactiveClaudeRejectedTokens = new Map<string, ClaudeRejectedToken>()
  protected inactiveCodexFetching = new Set<string>()
  protected inactiveCodexFetchInFlight = false
  protected lastInactiveClaudeFetchAt = 0
  protected inactiveClaudeAccountsGeneration = 0
  protected lastInactiveCodexFetchAt = 0
  protected inactiveCodexAccountsGeneration = 0
  protected stateListeners = new Set<(state: RateLimitState) => void>()

  private publicationPending = false
  private publicationInFlight: Promise<void> | null = null
  protected publicationStopped = false

  constructor() {}

  onStateChange(listener: (state: RateLimitState) => void): () => void {
    this.stateListeners.add(listener)
    return () => {
      this.stateListeners.delete(listener)
    }
  }

  protected abstract getState(): Promise<RateLimitState>

  protected buildInactiveArray(
    cache: Map<string, ProviderRateLimits>,
    fetching: Set<string>
  ): InactiveAccountUsage[] {
    const result: InactiveAccountUsage[] = []
    for (const [accountId, limits] of cache) {
      result.push({
        accountId,
        rateLimits: limits,
        updatedAt: limits.updatedAt,
        isFetching: fetching.has(accountId)
      })
    }
    // New uncached accounts still need loading indicators.
    for (const accountId of fetching) {
      if (!cache.has(accountId)) {
        result.push({
          accountId,
          rateLimits: null,
          updatedAt: 0,
          isFetching: true
        })
      }
    }
    return result
  }

  protected rememberUsageReadingAccount(
    provider: 'claude' | 'codex',
    target: { runtime: 'host' | 'wsl' },
    home: string | null | undefined,
    provenance: string | null
  ): void {
    const previous = this.usageReadingAccounts[provider]
    // The same object while unchanged: its identity is how readers see the reading's source move.
    this.usageReadingAccounts[provider] =
      target.runtime !== 'host' || !home || provenance === null
        ? undefined
        : previous?.home === home && previous.provenance === provenance
          ? previous
          : { home, provenance }
  }

  protected updateState(next: InternalRateLimitState): void {
    this.state = next
    this.pushToRenderer()
  }

  getAccountRefreshGenerations(): readonly [claude: number, codex: number] {
    return [this.claudeFetchGeneration, this.codexFetchGeneration]
  }

  protected pushToRenderer(): void {
    if (this.publicationStopped) {
      return
    }
    this.publicationPending = true
    if (!this.publicationInFlight) {
      this.publicationInFlight = Promise.resolve().then(() => this.publishLatestState())
      void this.publicationInFlight.catch((error: unknown) =>
        console.warn('[rate-limits] Failed to publish usage state', error)
      )
    }
  }

  private async publishLatestState(): Promise<void> {
    try {
      while (this.publicationPending && !this.publicationStopped) {
        this.publicationPending = false
        if (!this.stateListeners.size && (!this.mainWindow || this.mainWindow.isDestroyed())) {
          continue
        }
        const claudeGeneration = this.claudeFetchGeneration
        const codexGeneration = this.codexFetchGeneration
        const antigravityGeneration = this.antigravityFetchGeneration
        let state: RateLimitState
        try {
          state = await this.getState()
        } catch (error) {
          if (this.publicationPending && !this.publicationStopped) {
            continue
          }
          throw error
        }
        // Usage-only updates can progress, but account switches invalidate snapshot attribution.
        if (
          this.publicationStopped ||
          claudeGeneration !== this.claudeFetchGeneration ||
          codexGeneration !== this.codexFetchGeneration ||
          antigravityGeneration !== this.antigravityFetchGeneration
        ) {
          continue
        }
        for (const listener of this.stateListeners) {
          try {
            listener(state)
          } catch {
            // One failing listener must not interrupt delivery.
          }
        }
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send('rateLimits:update', state)
        }
      }
    } finally {
      this.publicationInFlight = null
    }
  }
}

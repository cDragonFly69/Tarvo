import { consumeCodexRateLimitResetCredit } from '../providers/codex/codex-fetcher'
import { RateLimitServiceInactiveAccounts } from './service-inactive-accounts'
import { hasUsageWindows } from './service-result-policy'
import {
  normalizeCodexAccountSelectionTarget,
  type CodexAccountSelectionTarget
} from '../../../shared/agent-accounts/codex/codex-selection-lane'
import {
  normalizeClaudeAccountSelectionTarget,
  type ClaudeAccountSelectionTarget
} from '../../claude-accounts/selection/runtime-selection'
import type {
  ProviderRateLimits,
  RateLimitRuntimeTarget,
  RateLimitState,
  CodexRateLimitResetResult
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export abstract class RateLimitServiceAccountRefresh extends RateLimitServiceInactiveAccounts {
  private manualRefresh: Promise<RateLimitState> | undefined

  refresh(): Promise<RateLimitState> {
    this.manualRefresh ??= this.runManualRefresh().finally(() => {
      this.manualRefresh = undefined
    })
    return this.manualRefresh
  }

  private async runManualRefresh(): Promise<RateLimitState> {
    // User refresh must bypass recent poll/focus throttles and include inactive managed accounts.
    this.lastInactiveClaudeFetchAt = 0
    this.lastInactiveCodexFetchAt = 0
    await Promise.allSettled([
      this.fetchAll({ force: true }),
      this.fetchInactiveClaudeAccountsOnOpen(),
      this.fetchInactiveCodexAccountsOnOpen()
    ])
    return this.getState()
  }

  async refreshIfStale(): Promise<RateLimitState> {
    // Reconnecting mobile needs fresh data, but subscription replay must not force redundant fetches.
    const plan = await this.getActiveWindowRefreshPlanViaRust(Date.now())
    await this.runActiveWindowRefreshPlan(plan)
    return this.getState()
  }

  /** The home and auth provenance the selected host-runtime reading was taken under. */
  usageReadingAccount(provider: 'claude' | 'codex'): { home: string; provenance: string } | null {
    return this.usageReadingAccounts[provider] ?? null
  }

  /** One provider's applied reading, without the snapshot work `getState` does. */
  usageReading(provider: 'claude' | 'codex' | 'antigravity' | 'grok'): ProviderRateLimits | null {
    return this.state[provider]
  }

  /** When an automatic read of each provider was last admitted, and which account's reading
   *  source the service held then; it counts only for that account. */
  private readonly automaticReadingAt: Partial<
    Record<
      'claude' | 'codex' | 'antigravity' | 'grok',
      { at: number; source: { home: string; provenance: string } | undefined }
    >
  > = {}

  /** An automatic, non-forced read of one provider's selected account. It waits out Retry-After
   *  and the failure backoff the poller keeps; with `notWithinMs` it also waits while a reading
   *  or an admitted automatic read of that account is that recent, however many callers ask.
   *  Returns whether it started a read. */
  requestUsageReading(
    provider: 'claude' | 'codex' | 'antigravity' | 'grok',
    options: { notWithinMs?: number } = {}
  ): boolean {
    if (provider === 'claude' && !this.isClaudeOAuthUsageEnabled()) {
      return false
    }
    const limits = this.state[provider]
    const now = Date.now()
    if (this.isFetching || this.isRetryAfterActive(limits)) {
      return false
    }
    if (limits?.status === 'error' && !this.failureRetryDue(provider, now)) {
      return false
    }
    if (options.notWithinMs !== undefined) {
      const checkedAt = limits?.status === 'ok' ? this.providerCheckedAt(provider, limits) : null
      const admitted = this.automaticReadingAt[provider]
      const currentSource =
        provider === 'claude' || provider === 'codex'
          ? this.usageReadingAccounts[provider]
          : undefined
      // After a switch, another account's read says nothing about this one.
      const sameAccount = admitted?.source === currentSource
      const last = Math.max(
        (sameAccount && admitted?.at) || Number.NEGATIVE_INFINITY,
        checkedAt ?? Number.NEGATIVE_INFINITY
      )
      if (now - last < options.notWithinMs) {
        return false
      }
    }
    this.automaticReadingAt[provider] = {
      at: now,
      source:
        provider === 'claude' || provider === 'codex'
          ? this.usageReadingAccounts[provider]
          : undefined
    }
    // Starts the failure clock as the poller's own retries do.
    this.lastActiveFailureRetryAtByProvider[provider] = now
    const trigger =
      provider === 'claude'
        ? this.fetchClaudeOnly()
        : provider === 'codex'
          ? this.fetchCodexOnly()
          : provider === 'grok'
            ? this.fetchGrokOnly()
            : this.fetchAntigravityOnly()
    void trigger.catch(() => {})
    return true
  }

  async refreshGrok(): Promise<RateLimitState> {
    // A switch must not keep the previous login's numbers while the new fetch is still running.
    await this.noteGrokAccountChange()
    await this.fetchGrokOnly({ force: true })
    return this.getState()
  }

  async refreshForAntigravityAccountChange(incomingId?: string): Promise<RateLimitState> {
    this.antigravityFetchGeneration += 1
    this.antigravityUsageAbortController.abort()
    this.antigravityUsageAbortController = new AbortController()
    this.lastInactiveAntigravityFetchAt = 0
    this.antigravityAccountsFetching.clear()
    this.antigravityAuthConfigured = false
    this.activeFailureStreakByProvider.antigravity = 0
    this.lastActiveFailureRetryAtByProvider.antigravity = 0
    this.activeAntigravityAccountId = incomingId ?? null
    const cached = incomingId && this.antigravityAccountUsageCache.get(incomingId)
    this.updateState({
      ...this.state,
      antigravity: this.withFetchingStatus(
        cached ? { ...cached, status: 'fetching' } : null,
        'antigravity'
      )
    })
    await this.fetchAntigravityOnly({ force: true })
    return this.getState()
  }

  invalidateOpenCodeGoCredentialState(options: { apiKeyCleared?: boolean } = {}): void {
    this.opencodeFetchGeneration += 1
    // Store/env keys survive cookie changes; only clearing the saved override hides its presence.
    if (options.apiKeyCleared) {
      this.openCodeGoApiKeyConfigured = false
    }
    // Invalidate visible and in-flight usage when credentials change.
    this.updateState({
      ...this.state,
      opencodeGo: this.withFetchingStatus(null, 'opencode-go')
    })
  }

  invalidateMiniMaxCredentialState(): void {
    this.minimaxFetchGeneration += 1
    // Clear before an old-cookie fetch can return.
    this.updateState({
      ...this.state,
      minimax: this.withFetchingStatus(null, 'minimax')
    })
  }

  invalidateZcodeCredentialState(): void {
    this.zcodeFetchGeneration += 1
    // Clear before an old-key fetch can return.
    this.updateState({
      ...this.state,
      zcode: this.withFetchingStatus(null, 'zcode')
    })
  }

  async refreshForCodexAccountChange(
    outgoingAccountId?: string | null,
    target?: CodexAccountSelectionTarget,
    incomingId?: string
  ): Promise<RateLimitState> {
    const nextTarget = normalizeCodexAccountSelectionTarget(target)
    // Weekly-only and monthly-only plans still need outgoing switcher snapshots.
    if (
      outgoingAccountId &&
      this.state.codex &&
      hasUsageWindows(this.state.codex) &&
      this.isSameCodexTarget(this.codexFetchTarget, nextTarget)
    ) {
      this.inactiveCodexCache.set(outgoingAccountId, this.state.codex)
    }
    const incoming =
      incomingId && this.isSameCodexTarget(this.codexFetchTarget, nextTarget)
        ? this.inactiveCodexCache.get(incomingId)
        : null
    this.codexFetchTarget = nextTarget
    this.codexFetchGeneration += 1
    this.activeFailureStreakByProvider.codex = 0
    this.inactiveCodexAccountsGeneration += 1
    this.pruneInactiveCodexState()
    // Preserve inactive debounce: probing every live credential home on each switch risks rotating tokens.
    // Only carry display windows from the selected account. A cached reading cannot authorize a send.
    this.updateState({
      ...this.state,
      codex: this.withFetchingStatus(incoming ? { ...incoming, status: 'fetching' } : null, 'codex')
    })
    await this.fetchCodexOnly({ force: true })
    return this.getState()
  }

  async refreshCodexForTarget(target?: CodexAccountSelectionTarget): Promise<RateLimitState> {
    const nextTarget = normalizeCodexAccountSelectionTarget(target)
    const targetChanged = !this.isSameCodexTarget(this.codexFetchTarget, nextTarget)
    this.codexFetchTarget = nextTarget
    this.codexFetchGeneration += 1
    this.activeFailureStreakByProvider.codex = 0
    this.updateState({
      ...this.state,
      codex: this.withFetchingStatus(targetChanged ? null : this.state.codex, 'codex')
    })
    await this.fetchCodexOnly({ force: true })
    return this.getState()
  }

  async consumeCodexRateLimitResetCredit(options: {
    idempotencyKey: string
    target: RateLimitRuntimeTarget
    codexHomePath: string | null
  }): Promise<CodexRateLimitResetResult> {
    const codexTarget = normalizeCodexAccountSelectionTarget(options.target)
    const codexHomePath = options.codexHomePath
    const scopedStateBeforeReset = await this.getState()
    const missingWslCodexHome = codexHomePath
      ? null
      : this.getMissingWslCodexHomeResult(codexTarget)
    if (missingWslCodexHome) {
      if (this.isSameCodexTarget(this.codexFetchTarget, codexTarget)) {
        await this.fetchCodexOnly({ force: true })
      }
      throw new Error(missingWslCodexHome.error ?? 'Codex home unavailable')
    }
    try {
      const outcome = await consumeCodexRateLimitResetCredit({
        codexHomePath,
        idempotencyKey: options.idempotencyKey
      })
      const state = await this.fetchCodexResetResultState(
        codexTarget,
        codexHomePath,
        scopedStateBeforeReset,
        outcome
      )
      return { outcome, state }
    } catch (error) {
      if (this.isSameCodexTarget(this.codexFetchTarget, codexTarget)) {
        await this.fetchCodexOnly({ force: true })
      }
      throw error
    }
  }

  async refreshForClaudeAccountChange(
    outgoingAccountId?: string | null,
    target?: ClaudeAccountSelectionTarget,
    incomingId?: string
  ): Promise<RateLimitState> {
    const nextTarget = normalizeClaudeAccountSelectionTarget(target)
    // Seed outgoing switcher data before clearing; a weekly-only kept snapshot still counts.
    if (
      outgoingAccountId &&
      this.state.claude &&
      hasUsageWindows(this.state.claude) &&
      this.isSameClaudeTarget(this.claudeFetchTarget, nextTarget)
    ) {
      this.inactiveClaudeCache.set(outgoingAccountId, this.state.claude)
    }
    const incoming =
      incomingId && this.isSameClaudeTarget(this.claudeFetchTarget, nextTarget)
        ? this.inactiveClaudeCache.get(incomingId)
        : null
    this.claudeFetchTarget = nextTarget
    this.inactiveClaudeAccountsGeneration += 1
    this.pruneInactiveClaudeState()
    this.claudeFetchGeneration += 1
    this.lastClaudeCheckCompletedAt = null
    this.activeFailureStreakByProvider.claude = 0
    // Outgoing statusline posts must not land on the incoming account during the switch.
    this.lastClaudeAuthSnapshot = null
    this.liveClaudeUsage = null
    this.usageReadingAccounts.claude = undefined
    this.lastInactiveClaudeFetchAt = 0
    this.updateState({
      ...this.state,
      claude: this.withFetchingStatus(
        incoming ? { ...incoming, status: 'fetching' } : null,
        'claude'
      )
    })
    await this.fetchClaudeOnly({ force: true })
    return this.getState()
  }

  async refreshClaudeForTarget(target?: ClaudeAccountSelectionTarget): Promise<RateLimitState> {
    const nextTarget = normalizeClaudeAccountSelectionTarget(target)
    const targetChanged = !this.isSameClaudeTarget(this.claudeFetchTarget, nextTarget)
    this.claudeFetchTarget = nextTarget
    this.claudeFetchGeneration += 1
    this.lastClaudeCheckCompletedAt = null
    this.activeFailureStreakByProvider.claude = 0
    if (targetChanged) {
      // Outgoing target posts must not land on the incoming target during the switch.
      this.lastClaudeAuthSnapshot = null
      this.liveClaudeUsage = null
      this.usageReadingAccounts.claude = undefined
    }
    this.updateState({
      ...this.state,
      claude: this.withFetchingStatus(targetChanged ? null : this.state.claude, 'claude')
    })
    await this.fetchClaudeOnly({ force: true })
    return this.getState()
  }
}

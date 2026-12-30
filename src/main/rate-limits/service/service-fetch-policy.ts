import { RateLimitServiceFetchTargets } from './service-fetch-targets'
import { withoutResetWindows } from './service-result-policy'
import {
  LIVE_CLAUDE_INGEST_DEDUPE_MS,
  MIN_REFETCH_MS,
  normalizeClaudeConfigDir,
  type ActiveRateLimitProvider
} from './service-types'
import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import type { ClaudeStatusLineRateLimits } from '../../../shared/agent-usage/rate-limits/claude-statusline-rate-limits'
import type { NormalizedClaudeAccountSelectionTarget } from '../../claude-accounts/selection/runtime-selection'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { isSameClaudeUsageReset } from '../providers/claude/claude-usage-window'
import {
  isSameClaudeUsageWindowViaRust,
  isStaleClaudeUsageWindowViaRust,
  mapClaudeUsageWindowViaRust
} from '../rust-quota-aggregation-client'
import { claudeOAuthUsageDisabledResult } from '../providers/claude/claude-usage-result'
import {
  ClaudeLiveUsageSessionReports,
  type ClaudeLiveUsageWindowKind
} from '../providers/claude/claude-live-usage-session-reports'
import { readUserClaudeConfigDir } from '../../claude-accounts/profiles/claude-profile-paths'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { openClaudeLiveUsageCache } from '../providers/claude/claude-live-usage-cache'

export abstract class RateLimitServiceFetchPolicy extends RateLimitServiceFetchTargets {
  private readonly claudeSessionReports = new ClaudeLiveUsageSessionReports()

  protected isClaudeOAuthUsageEnabled(): boolean {
    return this.claudeOAuthUsageEnabledResolver?.() ?? false
  }

  protected claudeUsageFetchSignal(signal: AbortSignal): AbortSignal {
    return AbortSignal.any([signal, this.claudeUsageAbortController.signal])
  }

  protected claudeUsageWithoutOAuth(): ProviderRateLimits {
    const live = this.liveClaudeUsage ? withoutResetWindows(this.liveClaudeUsage, Date.now()) : null
    return live?.session || live?.weekly ? live : claudeOAuthUsageDisabledResult()
  }

  protected getMiniMaxCredentialError(message: string): ProviderRateLimits {
    return {
      provider: 'minimax',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: message,
      status: 'error',
      usageMetadata: { failureKind: 'keychain-unavailable', source: 'web' }
    }
  }

  protected getZcodePlanCredentialError(message: string): ProviderRateLimits {
    return {
      provider: 'zcode',
      session: null,
      weekly: null,
      monthly: null,
      updatedAt: Date.now(),
      error: message,
      status: 'error',
      usageMetadata: { failureKind: 'keychain-unavailable', source: 'web' }
    }
  }

  protected claudeStateAtCycleStart(limits: ProviderRateLimits | null): ProviderRateLimits {
    return this.isClaudeOAuthUsageEnabled()
      ? this.withFetchingStatus(limits, 'claude')
      : this.claudeUsageWithoutOAuth()
  }

  // Retry-After remains binding even when live posts restore ok display; early polls waste budget and prolong 429s.
  protected isRetryAfterActive(limits: ProviderRateLimits | null): boolean {
    return Boolean(limits?.usageMetadata?.retryAtMs && limits.usageMetadata.retryAtMs > Date.now())
  }

  // A live receipt preserves display, not proof of selected-account freshness.
  protected isLiveClaudeUsageFresh(limits: ProviderRateLimits | null): boolean {
    return Boolean(
      limits?.status === 'ok' &&
      limits.usageMetadata?.source === 'live-session' &&
      Date.now() - limits.updatedAt < MIN_REFETCH_MS
    )
  }

  // Claude's Retry-After binds automated checks; user refreshes may pass.
  protected shouldSkipAutomatedFetch(
    provider: ActiveRateLimitProvider,
    limits: ProviderRateLimits | null
  ): boolean {
    return (
      (provider === 'claude' && this.isRetryAfterActive(limits)) ||
      (provider === 'antigravity' &&
        limits?.status === 'unavailable' &&
        limits.usageMetadata?.failureKind === 'no-subscription')
    )
  }

  protected resolveClaudeFetchApply(
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null
  ): ProviderRateLimits {
    if (!this.isClaudeOAuthUsageEnabled()) {
      return this.claudeUsageWithoutOAuth()
    }
    this.lastClaudeCheckCompletedAt = fresh.updatedAt
    // Failed OAuth must preserve newer live display while forwarding Retry-After to the poll gate.
    const current = this.state.claude
    if (fresh.status !== 'ok' && current && this.isLiveClaudeUsageFresh(current)) {
      const retryAtMs = fresh.usageMetadata?.retryAtMs
      return retryAtMs
        ? { ...current, usageMetadata: { ...current.usageMetadata, retryAtMs } }
        : current
    }
    return this.applyStalePolicy(fresh, previous)
  }

  protected async rememberClaudeAuthSnapshot(
    authPreparation: ClaudeRuntimeAuthPreparation | undefined,
    claudeGeneration: number,
    claudeTarget: NormalizedClaudeAccountSelectionTarget
  ): Promise<void> {
    const liveUsageCache = await openClaudeLiveUsageCache()
    // A switch during resolver await invalidates attribution; never restore the outgoing configDir.
    if (
      claudeGeneration !== this.claudeFetchGeneration ||
      !this.isSameClaudeTarget(claudeTarget, this.claudeFetchTarget)
    ) {
      return
    }
    const snapshot = {
      // System Default uses the user config folder without injecting a managed one.
      configDir: normalizeClaudeConfigDir(
        authPreparation?.envPatch.CLAUDE_CONFIG_DIR ??
          getClaudeProfileRouter()?.userConfigDir() ??
          readUserClaudeConfigDir(process.env)
      ),
      home: authPreparation?.configDir,
      provenance: authPreparation?.provenance ?? 'system'
    }
    if (
      snapshot.configDir !== this.lastClaudeAuthSnapshot?.configDir ||
      snapshot.provenance !== this.lastClaudeAuthSnapshot?.provenance
    ) {
      this.liveClaudeUsage = liveUsageCache?.read(snapshot.configDir) ?? null
    }
    this.lastClaudeAuthSnapshot = snapshot
  }

  async ingestLiveClaudeRateLimits(event: ClaudeStatusLineRateLimits): Promise<void> {
    const liveUsageCache = await openClaudeLiveUsageCache()
    // Fall back to the default user configDir if a live stream-json frame arrives before the first poll.
    const defaultConfigDir = normalizeClaudeConfigDir(
      getClaudeProfileRouter()?.userConfigDir() ?? readUserClaudeConfigDir(process.env)
    )
    const eventConfigDir = normalizeClaudeConfigDir(event.configDir)
    const snapshot =
      this.lastClaudeAuthSnapshot ??
      (eventConfigDir && eventConfigDir === defaultConfigDir
        ? { configDir: defaultConfigDir, home: undefined, provenance: 'system' }
        : null)
    if (!snapshot) {
      console.debug('[rate-limits] dropped live Claude usage: no auth snapshot yet', {
        eventConfigDir: event.configDir
      })
      return
    }
    // Hydrate disk cache before merging an early partial stream-json frame so the other cached window is preserved.
    if (!this.lastClaudeAuthSnapshot && !this.liveClaudeUsage && defaultConfigDir) {
      this.liveClaudeUsage = liveUsageCache?.read(defaultConfigDir) ?? null
    }
    // Different accounts/runtimes report their own quota; never merge them into this bar.
    if (eventConfigDir !== snapshot.configDir) {
      console.debug('[rate-limits] dropped live Claude usage: configDir mismatch', {
        eventConfigDir: event.configDir,
        snapshotConfigDir: snapshot.configDir
      })
      return
    }
    const previous = this.state.claude
    const now = Date.now()
    const configDir = snapshot.configDir
    // Pair paneKey with sessionId so a conversation resumed in two panes cannot interleave into a fake reset.
    const reporterKey = event.sessionId
      ? event.paneKey
        ? JSON.stringify([event.paneKey, event.sessionId])
        : event.sessionId
      : null
    const sessionReports = this.claudeSessionReports
    // An idle session's older snapshot must not roll back newer account usage.
    const keepIfNewer = async (
      kind: ClaudeLiveUsageWindowKind,
      incoming: RateLimitWindow | null,
      current: RateLimitWindow | null | undefined
    ): Promise<RateLimitWindow | null> => {
      if (!incoming) {
        return null
      }
      const reset = sessionReports.recordReset(reporterKey, configDir, kind, incoming, now)
      if (
        current &&
        sessionReports.isUnchanged(reporterKey, configDir, kind, incoming) &&
        !(await isSameClaudeUsageWindowViaRust(current, incoming)) &&
        sessionReports.isResetWindow(configDir, kind, incoming, now)
      ) {
        return null
      }
      if (
        (await isStaleClaudeUsageWindowViaRust(current, incoming, now)) &&
        !(reset && isSameClaudeUsageReset(current?.resetsAt ?? null, incoming.resetsAt))
      ) {
        return null
      }
      return (await isSameClaudeUsageWindowViaRust(current ?? null, incoming))
        ? (current ?? null)
        : incoming
    }
    const [incomingSession, incomingWeekly] = await Promise.all([
      mapClaudeUsageWindowViaRust(event.fiveHour ?? undefined, 300),
      mapClaudeUsageWindowViaRust(event.sevenDay ?? undefined, 10080)
    ])
    const [freshSession, freshWeekly] = await Promise.all([
      keepIfNewer('session', incomingSession, previous?.session),
      keepIfNewer('weekly', incomingWeekly, previous?.weekly)
    ])
    if (reporterKey !== null) {
      sessionReports.remember(
        reporterKey,
        configDir,
        {
          session: incomingSession,
          weekly: incomingWeekly
        },
        now
      )
    }
    if (!freshSession && !freshWeekly) {
      return
    }
    // Kept snapshots can outlive a reset; never relabel a past-reset window as live.
    const inherited = previous ? withoutResetWindows(previous, now) : null
    const priorLive = this.liveClaudeUsage ? withoutResetWindows(this.liveClaudeUsage, now) : null
    // Statusline posts carry no plan; keep the one read for this same login, with its account.
    const sameLogin = inherited?.usageMetadata?.authProvenance === snapshot.provenance
    // Partial statusline payloads leave unreported windows unchanged.
    const session = freshSession ?? inherited?.session ?? priorLive?.session ?? null
    const weekly = freshWeekly ?? inherited?.weekly ?? priorLive?.weekly ?? null
    // Stale posts that repeat the surviving window must not refresh live-feed age.
    const droppedStale = (incomingSession && !freshSession) || (incomingWeekly && !freshWeekly)
    if (
      droppedStale &&
      (await isSameClaudeUsageWindowViaRust(previous?.session ?? null, session)) &&
      (await isSameClaudeUsageWindowViaRust(previous?.weekly ?? null, weekly))
    ) {
      return
    }
    this.liveClaudeUsage = {
      provider: 'claude',
      session: freshSession ?? priorLive?.session ?? null,
      weekly: freshWeekly ?? priorLive?.weekly ?? null,
      updatedAt: now,
      error: null,
      status: 'ok',
      usageMetadata: {
        source: 'live-session',
        lastSuccessfulSource: 'live-session',
        authProvenance: snapshot.provenance
      }
    }
    liveUsageCache?.write(configDir, this.liveClaudeUsage)
    this.rememberUsageReadingAccount(
      'claude',
      this.claudeFetchTarget,
      snapshot.home,
      snapshot.provenance
    )
    if (
      previous?.status === 'ok' &&
      previous.usageMetadata?.source === 'live-session' &&
      now - previous.updatedAt < LIVE_CLAUDE_INGEST_DEDUPE_MS &&
      (await isSameClaudeUsageWindowViaRust(previous.session, session)) &&
      (await isSameClaudeUsageWindowViaRust(previous.weekly, weekly))
    ) {
      return
    }
    this.activeFailureStreakByProvider.claude = 0
    this.updateState({
      ...this.state,
      claude: {
        provider: 'claude',
        session,
        weekly,
        // Statusline lacks Fable scope and credits; retain the latest OAuth values.
        fableWeekly: inherited?.fableWeekly ?? null,
        extraUsage: inherited?.extraUsage ?? null,
        ...(sameLogin && inherited.planType ? { planType: inherited.planType } : {}),
        updatedAt: Date.now(),
        error: null,
        status: 'ok',
        usageMetadata: {
          source: 'live-session',
          lastSuccessfulSource: 'live-session',
          credentialSource: previous?.usageMetadata?.credentialSource,
          retryAtMs: previous?.usageMetadata?.retryAtMs,
          authProvenance: snapshot.provenance,
          ...(sameLogin && inherited.usageMetadata?.readingAccount
            ? { readingAccount: inherited.usageMetadata.readingAccount }
            : {})
        }
      }
    })
  }
}

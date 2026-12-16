import { readRecord } from '../../app-server/codex-item-field-readers'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import type { AgentSessionUsageLimit } from '../../../../shared/agent-session/failures/agent-session-usage-limit'
import {
  classifyCodexRateLimitWindows,
  CODEX_SESSION_WINDOW_MINUTES,
  CODEX_WEEKLY_WINDOW_MINUTES,
  type CodexRateLimitWindowsSnapshot
} from '../../../rate-limits/providers/codex/codex-rate-limit-window-classification'

import { CODEX_QUOTA_RESERVE_PERCENT } from '../../../../shared/agent-usage/rate-limits/codex-quota-reserve'
import { quotaReserveReached } from '../../../../shared/agent-usage/rate-limits/quota-reserve-threshold'
export { CODEX_QUOTA_RESERVE_PERCENT } from '../../../../shared/agent-usage/rate-limits/codex-quota-reserve'
const READING_FRESH_MS = 15_000
const READING_TIMEOUT_MS = 10_000
const FAILURE_RETRY_COOLDOWN_MS = 30_000
const ACCOUNT_READ_ATTEMPTS = 3

export function codexQuotaReserveLimit(
  snapshot: CodexRateLimitWindowsSnapshot,
  now: number
): AgentSessionUsageLimit | null {
  const windows = classifyCodexRateLimitWindows(snapshot)
  const low = (
    [
      ['session', CODEX_SESSION_WINDOW_MINUTES],
      ['weekly', CODEX_WEEKLY_WINDOW_MINUTES]
    ] as const
  ).flatMap(([window, minutes]) => {
    const raw = windows[window]
    if (!raw || !quotaReserveReached(raw.usedPercent, CODEX_QUOTA_RESERVE_PERCENT)) {
      return []
    }
    const duration = raw.windowDurationMins
    if (
      duration != null &&
      (typeof duration !== 'number' ||
        !Number.isFinite(duration) ||
        Math.abs(duration - minutes) > 1)
    ) {
      return []
    }
    if (
      duration == null &&
      window === 'session' &&
      (snapshot.planType === 'free' || snapshot.planType === 'go')
    ) {
      return []
    }
    const resetsAt =
      typeof raw.resetsAt === 'number' && Number.isFinite(raw.resetsAt) && raw.resetsAt > 0
        ? raw.resetsAt * 1000
        : undefined
    return resetsAt !== undefined && resetsAt <= now ? [] : [{ window, resetsAt }]
  })
  if (low.length === 0) {
    return null
  }
  const resets = low.flatMap(({ resetsAt }) => (resetsAt === undefined ? [] : [resetsAt]))
  return {
    ...(low.length === 1 ? { window: low[0]!.window } : {}),
    ...(resets.length === low.length ? { resetsAt: Math.max(...resets) } : {})
  }
}

/** One launch owns its readings; a relaunch must prove its account again. */
export class CodexQuotaReserve {
  private snapshot: CodexRateLimitWindowsSnapshot = {}
  private checkedAt: number | undefined
  private subscription: boolean | undefined
  private revision = 0
  private accountRevision = 0
  private reading: Promise<void> | undefined
  private heldLimit: AgentSessionUsageLimit | null = null
  private checkFailed = false
  private lastFailedAt: number | undefined

  constructor(
    private readonly deps: {
      request: CodexAppServerConnection['request']
      changed: (snapshot: CodexRateLimitWindowsSnapshot) => void
      now?: () => number
    }
  ) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  invalidateAccount(): void {
    this.checkFailed = true
    this.lastFailedAt = undefined
    this.subscription = undefined
    this.checkedAt = undefined
    this.snapshot = {}
    this.accountRevision += 1
    this.revision += 1
  }

  private resetNeedsReading(): boolean {
    return [this.snapshot.primary, this.snapshot.secondary].some(
      (window) =>
        quotaReserveReached(window?.usedPercent, CODEX_QUOTA_RESERVE_PERCENT) &&
        typeof window?.resetsAt === 'number' &&
        window.resetsAt * 1000 <= this.now()
    )
  }

  observe(payload: unknown, broadcast = true, replace = false): boolean {
    const envelope = readRecord(payload)
    const update = readRecord(readRecord(envelope.rateLimitsByLimitId).codex ?? envelope.rateLimits)
    if (this.subscription === false || (update.limitId != null && update.limitId !== 'codex')) {
      return false
    }
    if (!Object.hasOwn(update, 'primary') && !Object.hasOwn(update, 'secondary')) {
      return false
    }
    if (replace && update.primary == null && update.secondary == null) {
      this.checkedAt = undefined
      this.checkFailed = true
      return false
    }
    const previous = this.snapshot
    const next = { ...previous, ...update }
    for (const key of ['primary', 'secondary'] as const) {
      next[key] =
        update[key] == null ? previous[key] : { ...previous[key], ...readRecord(update[key]) }
    }
    const windows = [next.primary, next.secondary].filter((window) => window != null)
    if (
      windows.length === 0 ||
      windows.some(
        (window) =>
          typeof window.usedPercent !== 'number' ||
          !Number.isFinite(window.usedPercent) ||
          window.usedPercent < 0 ||
          (window.windowDurationMins != null &&
            (typeof window.windowDurationMins !== 'number' ||
              !Number.isFinite(window.windowDurationMins) ||
              window.windowDurationMins <= 0)) ||
          (window.resetsAt != null &&
            (typeof window.resetsAt !== 'number' ||
              !Number.isFinite(window.resetsAt) ||
              window.resetsAt < 0))
      )
    ) {
      this.checkedAt = undefined
      this.checkFailed = true
      return false
    }
    this.snapshot = next
    const limit = codexQuotaReserveLimit(next, this.now())
    if (limit || !this.resetNeedsReading()) {
      this.heldLimit = limit
    }
    this.checkedAt = this.now()
    if (this.subscription === true && !this.resetNeedsReading()) {
      this.checkFailed = false
      this.lastFailedAt = undefined
    }
    this.revision += 1
    if (broadcast) {
      this.deps.changed(this.snapshot)
    }
    return true
  }

  observeAccountUsage(account: unknown, payload: unknown, broadcast = true): boolean {
    const type = readRecord(account).type
    if (type === 'apiKey') {
      this.subscription = false
      this.heldLimit = null
      this.checkFailed = false
      this.lastFailedAt = undefined
      this.checkedAt = this.now()
      this.revision += 1
      return true
    }
    if (type === 'chatgpt') {
      this.subscription = true
    }
    return this.observe(payload, broadcast, true)
  }

  reserveFailure() {
    const limit = this.subscription === false ? null : this.heldLimit
    return limit ? agentSessionFailureFact('usageReserveReached', { usageLimit: limit }) : null
  }

  failure() {
    return (
      this.reserveFailure() ??
      (this.checkFailed ? agentSessionFailureFact('usageCheckFailed') : null)
    )
  }

  shouldWaitForPrepare(): boolean {
    return this.reserveFailure() !== null || !this.checkFailed
  }
  isAccountVerified = (): boolean => this.subscription !== undefined
  lastCheckedAt = (): number | undefined => this.checkedAt
  observeSeed(snapshot: CodexRateLimitWindowsSnapshot): boolean {
    const previousCheckedAt = this.checkedAt
    const updated = this.observe({ rateLimits: snapshot }, false)
    this.checkedAt = previousCheckedAt
    return updated
  }

  private beginReading(): Promise<void> {
    this.reading ??= this.refresh()
      .catch((error: unknown) => {
        this.checkFailed = true
        this.lastFailedAt = this.now()
        this.checkedAt = undefined
        throw error
      })
      .finally(() => {
        this.reading = undefined
      })
    return this.reading
  }

  private inFailureCooldown(now: number): boolean {
    const failedAt = this.lastFailedAt ?? Number.NEGATIVE_INFINITY
    return this.checkFailed && !this.reserveFailure() && now - failedAt < FAILURE_RETRY_COOLDOWN_MS
  }

  async prepare(): Promise<void> {
    const now = this.now()
    if (
      this.subscription !== undefined &&
      !this.failure() &&
      !this.resetNeedsReading() &&
      this.checkedAt !== undefined &&
      now - this.checkedAt < READING_FRESH_MS
    ) {
      return
    }
    if (this.inFailureCooldown(now)) {
      return
    }
    await this.beginReading()
  }

  /** Re-read fresh account quota while a turn runs; failures keep the previous held limit. */
  async checkNow(minIntervalMs = 0): Promise<void> {
    if (this.subscription === false) {
      return
    }
    const now = this.now()
    if (
      minIntervalMs > 0 &&
      this.checkedAt !== undefined &&
      now - this.checkedAt < minIntervalMs &&
      !this.resetNeedsReading()
    ) {
      return
    }
    if (this.inFailureCooldown(now)) {
      return
    }
    await this.beginReading()
  }

  private async refresh(): Promise<void> {
    for (let attempt = 0; attempt < ACCOUNT_READ_ATTEMPTS; attempt += 1) {
      if (await this.refreshCurrentAccount()) {
        return
      }
    }
    throw new Error('Codex account kept changing while reading quota.')
  }

  private async refreshCurrentAccount(): Promise<boolean> {
    const accountRevision = this.accountRevision
    if (this.subscription === undefined) {
      const account = readRecord(
        await this.deps.request('account/read', {}, { timeoutMs: READING_TIMEOUT_MS })
      ).account
      const type = readRecord(account).type
      if (accountRevision !== this.accountRevision) {
        return false
      }
      if (type !== 'apiKey' && type !== 'chatgpt') {
        throw new Error('Codex account type could not be verified.')
      }
      this.subscription = type === 'chatgpt'
    }
    if (!this.subscription) {
      this.heldLimit = null
      this.checkFailed = false
      this.lastFailedAt = undefined
      this.checkedAt = this.now()
      return true
    }
    const revision = this.revision
    const reply = await this.deps.request(
      'account/rateLimits/read',
      {},
      { timeoutMs: READING_TIMEOUT_MS }
    )
    if (accountRevision !== this.accountRevision) {
      return false
    }
    if (revision !== this.revision && this.checkedAt !== undefined && !this.resetNeedsReading()) {
      return true
    }
    if (revision !== this.revision || !this.observe(reply, true, true)) {
      throw new Error('Codex did not report valid account quota windows.')
    }
    if (this.resetNeedsReading()) {
      throw new Error('Codex returned expired account quota; refresh usage before continuing.')
    }
    this.checkedAt = this.now()
    return true
  }
}

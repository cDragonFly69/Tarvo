import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { CodexQuotaReserve } from '../catalog/codex-quota-reserve'
import type { CodexCachedQuotaSnapshot } from '../catalog/codex-quota-reserve-seed'
import { CodexQuotaTurnWatcher } from './codex-quota-turn-watcher'
import type { CodexRateLimitWindowsSnapshot } from '../../../rate-limits/providers/codex/codex-rate-limit-window-classification'
import {
  cancelCodexStructuredTurn,
  compactCodexStructuredSession
} from '../prompts/codex-structured-prompt-ownership'
import {
  codexGoalStartsWork,
  changeCodexThreadGoalWithSettings
} from '../threads/codex-structured-thread-goal'
import type { StructuredAgentSessionAdapter } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { requireLiveCodexSession } from './codex-structured-session-state'
import { stopCodexBackgroundTasks } from '../background-work/codex-background-task-stops'
import type {
  CodexSession,
  CodexStructuredSessionAdapterDeps
} from './codex-structured-session-state'
import { codexDispatchRejection } from '../turns/codex-structured-turn-end-settlement'

/** Never stall a warm session longer than this waiting on remote quota verification. */
const PREPARE_WAIT_BUDGET_MS = 500
/** Fresh sessions with no prior account verification wait longer before failing open. */
const COLD_PREPARE_WAIT_BUDGET_MS = 2_500
/** Quota pauses get a short graceful budget before the provider is hard-stopped. */
const QUOTA_PAUSE_GRACE_MS = 600

export class CodexQuotaProtection {
  private readonly stopping = new WeakMap<CodexSession, Promise<void>>()
  private readonly recheck = new WeakSet<CodexSession>()
  private readonly knownSnapshotByHome = new Map<string, CodexCachedQuotaSnapshot>()
  private readonly lastSeededAt = new WeakMap<CodexSession, number>()
  private readonly watcher: CodexQuotaTurnWatcher

  constructor(
    private readonly sessions: Map<string, CodexSession>,
    private readonly deps: Pick<
      CodexStructuredSessionAdapterDeps,
      'now' | 'logger' | 'requestTimeoutMs' | 'readCachedQuotaSnapshot'
    >
  ) {
    this.watcher = new CodexQuotaTurnWatcher(this.sessions, this.deps.logger)
  }

  private reserveFor(id: string, session: CodexSession): CodexQuotaReserve | undefined {
    const provider = session.appliedSettings?.requestMetadata().provider
    if (session.authentication === 'api' || (provider !== undefined && provider !== 'openai')) {
      session.quotaReserve = undefined
      return undefined
    }
    session.quotaReserve ??= new CodexQuotaReserve({
      request: (method, params, options) => session.connection.request(method, params, options),
      changed: (snapshot) => this.changed(id, session, snapshot),
      now: this.deps.now
    })
    return session.quotaReserve
  }

  private seedFromCache(session: CodexSession, reserve: CodexQuotaReserve): void {
    if (!session.codexHome) {
      return
    }
    const remembered =
      this.knownSnapshotByHome.get(normalizeRuntimePathForComparison(session.codexHome)) ?? null
    const cached = this.deps.readCachedQuotaSnapshot?.(session.codexHome) ?? null
    const latest =
      remembered && cached
        ? remembered.observedAt >= cached.observedAt
          ? remembered
          : cached
        : (remembered ?? cached)
    const newestApplied = Math.max(
      this.lastSeededAt.get(session) ?? Number.NEGATIVE_INFINITY,
      reserve.lastCheckedAt() ?? Number.NEGATIVE_INFINITY
    )
    if (latest && latest.observedAt > newestApplied && reserve.observeSeed(latest.snapshot)) {
      this.lastSeededAt.set(session, latest.observedAt)
    }
  }

  async prepare(id: string) {
    const session = this.sessions.get(id)
    if (!session || session.ended) {
      return null
    }
    const reserve = this.reserveFor(id, session)
    if (reserve) {
      this.seedFromCache(session, reserve)
    }
    try {
      await this.stopping.get(session)
      if (reserve) {
        const waitForPrepare = reserve.shouldWaitForPrepare()
        const waitBudgetMs = reserve.isAccountVerified()
          ? PREPARE_WAIT_BUDGET_MS
          : COLD_PREPARE_WAIT_BUDGET_MS
        const pending = reserve.prepare()
        // Keep background quota refresh errors observed if the budget expires before it settles.
        void pending.catch(() => undefined)
        if (waitForPrepare) {
          let timer: ReturnType<typeof setTimeout> | undefined
          const budget = new Promise<void>((resolve) => {
            timer = setTimeout(resolve, waitBudgetMs)
            timer.unref?.()
          })
          try {
            await Promise.race([pending, budget])
          } finally {
            clearTimeout(timer)
          }
        }
      }
    } catch (error) {
      this.deps.logger?.error('Codex quota verification failed', {
        scope: 'quota-protection',
        sessionId: id,
        error
      })
      const known = reserve?.reserveFailure()
      return known ? codexDispatchRejection({ ...known, neverReachedAgent: true }) : null
    }
    const failure = reserve?.reserveFailure()
    return failure ? codexDispatchRejection({ ...failure, neverReachedAgent: true }) : null
  }

  compact: NonNullable<StructuredAgentSessionAdapter['compact']> = async (input) => {
    const quota = await this.prepare(input.sessionId)
    if (quota) {
      return { state: 'rejected', ...quota }
    }
    return compactCodexStructuredSession(
      requireLiveCodexSession(this.sessions, input.sessionId),
      input,
      this.deps.requestTimeoutMs
    )
  }

  changeThreadGoal: NonNullable<StructuredAgentSessionAdapter['changeThreadGoal']> = async (
    input
  ) => {
    if (codexGoalStartsWork(input.change)) {
      const quota = await this.prepare(input.sessionId)
      if (quota) {
        return { ok: false, rejected: quota.reason }
      }
    }
    const session = requireLiveCodexSession(this.sessions, input.sessionId)
    return changeCodexThreadGoalWithSettings(
      session,
      input,
      this.deps.requestTimeoutMs,
      () => this.sessions.get(input.sessionId) === session
    )
  }

  observe(id: string, session: CodexSession, method: string, params: unknown): void {
    const reserve = this.reserveFor(id, session)
    if (method === 'account/updated') {
      if (session.codexHome) {
        this.knownSnapshotByHome.delete(normalizeRuntimePathForComparison(session.codexHome))
      }
      reserve?.invalidateAccount()
    }
    if (method === 'account/rateLimits/updated') {
      reserve?.observe(params)
    }
  }

  reconcile(id: string, session: CodexSession, method: string): void {
    const action = this.watcher.reconcile(
      id,
      session,
      method,
      () => session.quotaReserve ?? this.reserveFor(id, session)
    )
    if (action.pause) {
      this.pause(id, session, action.checkGoal)
    }
  }

  private changed(id: string, source: CodexSession, snapshot: CodexRateLimitWindowsSnapshot): void {
    if (this.sessions.get(id) !== source || source.ended) {
      return
    }
    const home = source.codexHome && normalizeRuntimePathForComparison(source.codexHome)
    if (home) {
      this.knownSnapshotByHome.set(home, {
        snapshot,
        observedAt: this.deps.now?.() ?? Date.now()
      })
    }
    for (const [targetId, target] of this.sessions) {
      if (
        target.ended ||
        (target !== source &&
          (!home ||
            !target.codexHome ||
            normalizeRuntimePathForComparison(target.codexHome) !== home))
      ) {
        continue
      }
      if (target !== source) {
        this.reserveFor(targetId, target)?.observe({ rateLimits: snapshot }, false)
      }
      this.pause(targetId, target, true)
    }
  }

  private pause(id: string, session: CodexSession, checkGoal = false): void {
    const failure = session.quotaReserve?.reserveFailure()
    if (!failure || session.ended) {
      return
    }
    if (this.stopping.has(session)) {
      this.recheck.add(session)
      return
    }
    const turns = [...(session.activeTurnIds ?? [])].filter(
      (turn) => !session.abortedTurnIds?.has(turn)
    )
    const tasks = session.backgroundTasks.allStopTargets().taskIds
    if (!checkGoal && turns.length === 0 && tasks.length === 0) {
      return
    }
    const current = () => this.sessions.get(id) === session && !session.ended
    const stop = async () => {
      for (const turn of turns) {
        const admission = session.translator?.quotaReserveReached?.(
          session.threadId,
          turn,
          failure.usageLimit ?? {}
        )
        if (admission && !admission.accepted) {
          throw new Error('Codex quota-protection notice could not be saved.')
        }
      }
      const result = await cancelCodexStructuredTurn({
        sessions: this.sessions,
        request: {
          sessionId: id,
          fence: session.fence,
          stoppedAt: this.deps.now?.() ?? Date.now()
        },
        requestTimeoutMs: this.deps.requestTimeoutMs,
        graceMs: QUOTA_PAUSE_GRACE_MS
      })
      if (!current()) {
        return
      }
      if (
        result.stop?.pause === 'unconfirmed' ||
        (turns.length > 0 &&
          !result.cancelled &&
          turns.some((turn) => session.activeTurnIds?.has(turn)))
      ) {
        throw new Error('Codex did not confirm quota-protection pause.')
      }
      const { taskIds: remainingTasks, unsupportedProcesses } =
        session.backgroundTasks.allStopTargets()
      if (unsupportedProcesses) {
        throw new Error('Codex cannot confirm background-process stops for quota protection.')
      }
      if (remainingTasks.length > 0) {
        const background = await stopCodexBackgroundTasks(
          this.sessions,
          { sessionId: id, fence: session.fence, taskIds: remainingTasks },
          this.deps.requestTimeoutMs
        )
        if (background.stillRunning) {
          throw new Error('Codex background work did not stop for quota protection.')
        }
      }
    }
    const stopping = stop()
      .catch(async (error: unknown) => {
        this.deps.logger?.error('Codex quota-protection pause failed', {
          scope: 'quota-protection',
          sessionId: id,
          error
        })
        if (current()) {
          this.watcher.unwatch(session)
          await session.forceCloseUnexpected?.(
            error instanceof Error ? error : new Error(String(error)),
            { brief: true }
          )
        }
      })
      .catch((error: unknown) => {
        this.deps.logger?.error('Codex quota-protection close failed', {
          scope: 'quota-protection',
          sessionId: id,
          error
        })
      })
      .finally(() => {
        this.stopping.delete(session)
        if (this.recheck.delete(session) && current()) {
          this.pause(id, session)
        }
      })
    this.stopping.set(session, stopping)
  }
}

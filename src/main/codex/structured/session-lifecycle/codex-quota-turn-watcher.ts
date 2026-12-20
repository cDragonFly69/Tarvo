import type { CodexQuotaReserve } from '../catalog/codex-quota-reserve'
import type { StructuredAgentSessionLogger } from '../../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import type { CodexSession } from './codex-structured-session-state'

/** Active turns refresh quota on this cadence when no provider notification arrived. */
export const QUOTA_WATCH_INTERVAL_MS = 3_000
export const QUOTA_WATCH_REFRESH_MIN_MS = 2_000

export type CodexQuotaTurnEventAction = { pause: boolean; checkGoal: boolean }

/** Keeps an active turn's quota fresh so a multi-step run cannot drain the reserve unnoticed. */
export class CodexQuotaTurnWatcher {
  private readonly timers = new WeakMap<CodexSession, ReturnType<typeof setTimeout>>()

  constructor(
    private readonly sessions: ReadonlyMap<string, CodexSession>,
    private readonly logger?: StructuredAgentSessionLogger
  ) {}

  reconcile(
    id: string,
    session: CodexSession,
    method: string,
    reserveFor: () => CodexQuotaReserve | undefined
  ): CodexQuotaTurnEventAction {
    if (method === 'turn/completed') {
      if ((session.activeTurnIds?.size ?? 0) === 0) {
        this.unwatch(session)
      }
      return { pause: true, checkGoal: true }
    }
    if (method === 'turn/started' || method === 'thread/goal/updated') {
      this.watch(id, session, reserveFor())
      return { pause: true, checkGoal: method === 'thread/goal/updated' }
    }
    if (method === 'item/started' || method === 'item/completed') {
      const reserve = reserveFor()
      this.watch(id, session, reserve)
      // Refresh between multi-step tool calls even when no quota notification arrived.
      void this.refresh(id, reserve)
      return { pause: true, checkGoal: false }
    }
    return { pause: false, checkGoal: false }
  }

  watch(id: string, session: CodexSession, reserve: CodexQuotaReserve | undefined): void {
    if (!reserve || session.ended || this.timers.has(session)) {
      return
    }
    this.schedule(id, session, reserve, QUOTA_WATCH_INTERVAL_MS)
  }

  private schedule(
    id: string,
    session: CodexSession,
    reserve: CodexQuotaReserve,
    delay: number
  ): void {
    const timer = setTimeout(async () => {
      if (this.sessions.get(id) !== session || session.ended) {
        this.unwatch(session)
        return
      }
      if ((session.activeTurnIds?.size ?? 0) === 0) {
        this.unwatch(session)
        return
      }
      const ok = await this.refresh(id, reserve)
      if (this.timers.get(session) === timer) {
        this.schedule(
          id,
          session,
          reserve,
          ok ? QUOTA_WATCH_INTERVAL_MS : Math.min(delay * 2, 30000)
        )
      }
    }, delay)
    timer.unref?.()
    this.timers.set(session, timer)
  }

  unwatch(session: CodexSession): void {
    const timer = this.timers.get(session)
    if (!timer) {
      return
    }
    clearTimeout(timer)
    this.timers.delete(session)
  }

  private async refresh(id: string, reserve: CodexQuotaReserve | undefined): Promise<boolean> {
    try {
      await reserve?.checkNow(QUOTA_WATCH_REFRESH_MIN_MS)
      return true
    } catch (error) {
      this.logger?.warn('Codex quota refresh during turn failed', {
        scope: 'quota-protection',
        sessionId: id,
        error
      })
      return false
    }
  }
}

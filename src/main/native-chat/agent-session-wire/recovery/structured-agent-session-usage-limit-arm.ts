// Arms a chat's current usage-limit cut to continue automatically at its reset.
import type { NativeChatUsageLimitCut } from '../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import {
  USAGE_LIMIT_CONTINUE_CHAIN_LIMIT,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'

type ArmService = {
  deps: {
    serialize: <T>(id: string, run: () => Promise<T>) => Promise<T>
    publish: (id: string) => void
    host: {
      store: {
        cancelUsageLimitContinue(
          id: string,
          cut: { turnItemId: string; resetsAt: number; cancelled?: boolean }
        ): Promise<unknown>
      }
    }
  }
  cold: { read(id: string, cold?: boolean): Promise<HostUsageLimitCut | null> }
  holds: { withSwitchReset<T extends NativeChatUsageLimitCut>(id: string, cut: T): T }
  told: Set<(sessionId?: string) => void>
}

export function armUsageLimitContinue(
  service: object,
  sessionId: string
): Promise<{ armed: boolean; resetsAt?: number }> {
  const target = service as ArmService
  return target.deps.serialize(sessionId, async () => {
    const read = await target.cold.read(sessionId, true)
    const cut = read && target.holds.withSwitchReset(sessionId, read)
    if (!cut || cut.turnEndedAt === undefined || cut.chain >= USAGE_LIMIT_CONTINUE_CHAIN_LIMIT) {
      return { armed: false }
    }
    await target.deps.host.store.cancelUsageLimitContinue(sessionId, {
      turnItemId: cut.turnItemId,
      resetsAt: cut.resetsAt ?? 0,
      cancelled: false
    })
    target.told.forEach((listener) => listener(sessionId))
    target.deps.publish(sessionId)
    return { armed: true, ...(cut.resetsAt !== undefined ? { resetsAt: cut.resetsAt } : {}) }
  })
}

export function withUsageLimitArm<T extends object>(
  limit: T
): T & { arm(sessionId: string): Promise<{ armed: boolean; resetsAt?: number }> } {
  return Object.assign(limit, {
    arm: (sessionId: string) => armUsageLimitContinue(limit, sessionId)
  })
}

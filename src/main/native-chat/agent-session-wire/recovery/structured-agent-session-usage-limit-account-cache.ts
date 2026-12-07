import type { NativeChatUsageLimitCut } from '../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { switchFreeIdentity } from './structured-agent-session-usage-limit-chain'
import type { SwitchReset } from './structured-agent-session-usage-limit-chain'
import { withMovedCutReset } from './structured-agent-session-usage-limit-account-schedule'
import type { UsageLimitAccountScope } from './structured-agent-session-usage-limit-account-types'
import type { UsageLimitRelaunchedCuts } from './structured-agent-session-usage-limit-relaunch'

/** A late cached reading must never undo newer spending, including cuts with no reset. */
export class UsageLimitAccountReadings {
  private readonly times = new Map<string, { account: string; at: number }>()

  observe(id: string, provider: string, scope: UsageLimitAccountScope): UsageLimitAccountScope {
    const account = scope.account
    if (!account) {
      return scope
    }
    const key = JSON.stringify([provider, scope.scope, account.key])
    const read: typeof account.read = () => {
      const reading = account.read()
      if (!reading || !Number.isFinite(reading.updatedAt)) {
        return null
      }
      const previous = this.times.get(id)
      if (previous?.account === key && reading.updatedAt < previous.at) {
        return null
      }
      this.times.set(id, { account: key, at: reading.updatedAt })
      return reading
    }
    read()
    return { ...scope, account: { ...account, read } }
  }

  retain(shown: ReadonlySet<string>): void {
    for (const id of this.times.keys()) {
      if (!shown.has(id)) {
        this.times.delete(id)
      }
    }
  }

  clear(): void {
    this.times.clear()
  }
}

export function accountSwitchReset<T extends NativeChatUsageLimitCut>(
  id: string,
  cut: T,
  moved: ReadonlyMap<string, { cut: string; to: AgentSessionAccountHome; at: number }>,
  relaunched: UsageLimitRelaunchedCuts
): T & SwitchReset {
  const at = relaunched.at(id, switchFreeIdentity(cut))
  return withMovedCutReset(
    moved.get(id) ?? (at ? { cut: switchFreeIdentity(cut), at } : undefined),
    cut
  )
}

export function accountSwitchRoom(
  id: string,
  cut: NativeChatUsageLimitCut & SwitchReset,
  providers: ReadonlyMap<string, string>,
  scopes: ReadonlyMap<string, UsageLimitAccountScope | undefined>,
  relaunched: UsageLimitRelaunchedCuts,
  now: number
): void {
  relaunched.askForRoom({
    id,
    cut,
    provider: providers.get(id),
    scope: scopes.get(id),
    now
  })
}

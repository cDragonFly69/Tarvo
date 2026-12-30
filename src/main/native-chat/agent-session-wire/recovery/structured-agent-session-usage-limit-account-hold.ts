import {
  NATIVE_CHAT_USAGE_LIMIT_MAX_OVERDUE_MS,
  type NativeChatUsageLimitCut
} from '../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import { rateLimitShowsRoom } from '../../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { CODEX_QUOTA_RESERVE_PERCENT } from '../../../../shared/agent-usage/rate-limits/codex-quota-reserve'
import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'
import {
  agentSessionAccountHomePath,
  pinnedAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  switchFreeIdentity,
  usageLimitContinueIdentity as identity,
  type HostUsageLimitCut,
  type SwitchReset
} from './structured-agent-session-usage-limit-chain'
import {
  sameAccountHome,
  UsageLimitRelaunchedCuts,
  usageLimitCutLaunch,
  usageLimitAttributionBindingHolds,
  type UsageLimitAttributionBinding
} from './structured-agent-session-usage-limit-relaunch'
import { isAccountHoldSchedulable } from './structured-agent-session-usage-limit-account-schedule'
import {
  accountSwitchReset,
  accountSwitchRoom,
  UsageLimitAccountReadings
} from './structured-agent-session-usage-limit-account-cache'
import {
  accountHoldVerdict,
  type UsageLimitAccountHold
} from './structured-agent-session-usage-limit-account-verdict'
import type {
  UsageLimitAccountScope,
  UsageLimitAccountVerdict
} from './structured-agent-session-usage-limit-account-types'
export type {
  UsageLimitAccountScope,
  UsageLimitAccountUsage,
  UsageLimitAccountVerdict
} from './structured-agent-session-usage-limit-account-types'
type AttributionHost = Pick<
  StructuredAgentSessionHostDeps,
  'launchAccountHome' | 'usageLimitAutoContinue'
> & { store: Pick<AgentSessionRecordStore, 'getRecord'> }

const GRACE_MS = 15_000

export class UsageLimitAccountHolds {
  private readonly holds = new Map<string, UsageLimitAccountHold>()
  private readonly scopes = new Map<string, UsageLimitAccountScope | undefined>()
  private readonly bindings = new Map<string, UsageLimitAttributionBinding>()
  private readonly providers = new Map<string, string>()
  private readonly observedReadings = new UsageLimitAccountReadings()
  private readonly movedSince = new Map<
    string,
    { cut: string; to: AgentSessionAccountHome; at: number }
  >()
  private readonly relaunched = new UsageLimitRelaunchedCuts()
  private launchHomes = new Map<string, Promise<AgentSessionAccountHome | null>>()
  private readings = new Map<string, Promise<UsageLimitAccountScope | undefined>>()

  beginPass(now = Date.now()): void {
    this.launchHomes = new Map()
    this.readings = new Map()
    this.relaunched.beginPass(now)
  }

  /** Re-attributed each pass: the person can move a chat to another account while it waits. The
   *  account the cut hit is the one its turn's runtime launched under, when the record still names
   *  that launch. */
  async attribute(
    id: string,
    host: AttributionHost,
    limited: Pick<HostUsageLimitCut, 'turnItemId' | 'resetsAt' | 'turnEndedAt' | 'fence'> &
      SwitchReset,
    now = Date.now()
  ): Promise<void> {
    const record = host.store.getRecord(id)
    const cutLaunch = usageLimitCutLaunch(record?.launchedAccount, limited.fence)
    const hit = { cut: switchFreeIdentity(limited), ...cutLaunch }
    const read = host.usageLimitAutoContinue?.accountUsage
    const binding = {
      witness: record ? host.usageLimitAutoContinue?.accountWitness?.(record.provider) : undefined,
      launchFence: record?.launchedAccount?.fence,
      runtimeFence: record?.lease?.runtimeFence
    }
    let scope: UsageLimitAccountScope | undefined
    let movedTo: AgentSessionAccountHome | null = null
    let relaunchedOn: AgentSessionAccountHome | null = null
    try {
      // WSL readings never reach this host, so a WSL launch keeps the cut's own reset.
      if (record?.location.wslDistro === null) {
        // Chats on one account share the answer; each chat stays on the account it ran on.
        const target = JSON.stringify([
          binding.witness,
          record.provider,
          record.ccSwitch?.route.providerId ?? null,
          pinnedAgentSessionAccountHome(record)
        ])
        let launch = this.launchHomes.get(target)
        if (!launch) {
          launch = (async () => (await host.launchAccountHome?.(record)) ?? null)()
          this.launchHomes.set(target, launch)
        }
        const home = (await launch) ?? record.accountHome
        movedTo = hit.home && !sameAccountHome(home, hit.home) ? home : null
        relaunchedOn = hit?.relaunched ? home : null
        const path = agentSessionAccountHomePath(home)
        if (read && home && path) {
          const key = JSON.stringify([binding.witness, record.provider, path])
          let reading = this.readings.get(key)
          if (!reading) {
            const pending = read(record.provider, home)
            this.readings.set(key, pending)
            reading = pending
          }
          scope = await reading
        }
      }
    } catch {
      // No attributable account this pass: the cut's own reset and any hold already seen decide.
    }
    if (record && !this.bindingHolds(id, host, binding)) {
      return
    }
    scope = record && scope ? this.observedReadings.observe(id, record.provider, scope) : scope
    this.scopes.set(id, scope)
    this.bindings.set(id, binding)
    if (record) {
      this.providers.set(id, record.provider)
    }
    const since = this.movedSince.get(id)
    if (!movedTo) {
      this.movedSince.delete(id)
    } else if (since?.cut !== hit.cut || !sameAccountHome(since.to, movedTo)) {
      this.movedSince.set(id, { cut: hit.cut, to: movedTo, at: now })
    }
    this.relaunched.note(
      id,
      hit?.cut ?? '',
      relaunchedOn,
      cutLaunch?.launchFence,
      now,
      limited.turnEndedAt
    )
  }

  /** What the chat's attribution was computed under; a send binds to this. */
  attributionBinding(id: string): UsageLimitAttributionBinding | undefined {
    return this.bindings.get(id)
  }

  bindingHolds(
    id: string,
    host: AttributionHost,
    binding: UsageLimitAttributionBinding | undefined
  ): boolean {
    const holds = usageLimitAttributionBindingHolds(id, host, binding)
    if (!holds) {
      this.scopes.delete(id)
      this.bindings.delete(id)
      this.relaunched.forget(id)
    }
    return holds
  }

  retain(shown: ReadonlySet<string>): void {
    for (const cache of [this.holds, this.scopes, this.bindings, this.providers, this.movedSince]) {
      for (const id of cache.keys()) {
        if (!shown.has(id)) {
          cache.delete(id)
        }
      }
    }
    this.relaunched.retain(shown)
    this.observedReadings.retain(shown)
  }

  clear(): void {
    this.holds.clear()
    this.scopes.clear()
    this.bindings.clear()
    this.providers.clear()
    this.observedReadings.clear()
    this.movedSince.clear()
    this.relaunched.clear()
    this.beginPass()
  }

  withSwitchReset<T extends NativeChatUsageLimitCut>(id: string, cut: T): T & SwitchReset {
    const switched = accountSwitchReset(id, cut, this.movedSince, this.relaunched)
    if (switched.resetsAt !== undefined || cut.turnEndedAt === undefined) {
      return switched
    }
    const reading = this.scopes.get(id)?.account?.read()
    return reading?.status === 'ok' &&
      reading.usageMetadata?.source !== 'live-session' &&
      reading.updatedAt - cut.turnEndedAt <= NATIVE_CHAT_USAGE_LIMIT_MAX_OVERDUE_MS &&
      reading.updatedAt > cut.turnEndedAt &&
      rateLimitShowsRoom(reading, cut.reserve ? CODEX_QUOTA_RESERVE_PERCENT : 0)
      ? { ...cut, resetsAt: reading.updatedAt, resetFromSwitch: true }
      : switched
  }

  refreshRecovery = (
    id: string,
    cut: NativeChatUsageLimitCut & SwitchReset,
    now = Date.now()
  ): void => accountSwitchRoom(id, cut, this.providers, this.scopes, this.relaunched, now)
  verdict(
    id: string,
    limited: {
      turnItemId: string
      resetsAt: number
      turnEndedAt?: number
      reserve?: true
    } & SwitchReset,
    now: number
  ): UsageLimitAccountVerdict {
    const moved = this.movedSince.get(id),
      movedCut = moved?.cut === switchFreeIdentity(limited)
    const cut = movedCut ? { ...limited, resetsAt: Math.min(limited.resetsAt, moved.at) } : limited
    let [scope, hold] = [this.scopes.get(id), this.holds.get(id)]
    const relaunchedCut = this.relaunched.at(id, switchFreeIdentity(limited)) !== undefined
    const awaitingRoom = limited.resetFromSwitch === true && relaunchedCut
    if (!hold && !scope) {
      return {
        resetsAt: cut.resetsAt,
        unknownReset: false,
        awaitingReading: cut.reserve === true,
        awaitingRoom,
        releasedByRoom: false
      }
    }
    if (
      hold?.cut !== identity(cut) ||
      (scope && hold.scope !== scope.scope) ||
      (scope?.account && hold.account !== undefined && hold.account !== scope.account.key)
    ) {
      hold = { cut: identity(cut), ...(scope ? { scope: scope.scope } : {}) }
      this.holds.set(id, hold)
    }
    hold.account = scope?.account?.key ?? hold.account
    return accountHoldVerdict({
      cut,
      movedCut,
      awaitingRoom,
      relaunched: relaunchedCut,
      scope,
      hold,
      now,
      roomAt: (account, reading) =>
        this.relaunched.roomAt(
          id,
          switchFreeIdentity(limited),
          account,
          reading,
          now,
          limited.reserve ? CODEX_QUOTA_RESERVE_PERCENT : 0
        )
    })
  }

  schedulable(
    id: string,
    cut: NativeChatUsageLimitCut & SwitchReset,
    now: number
  ): cut is NativeChatUsageLimitCut & { resetsAt: number; turnEndedAt: number } {
    return isAccountHoldSchedulable(cut, now, (limited) => this.verdict(id, limited, now))
  }

  ready(
    id: string,
    cut: {
      turnItemId: string
      resetsAt: number
      turnEndedAt?: number
      reserve?: true
    } & SwitchReset,
    now: number,
    notBefore = 0
  ): boolean {
    const hold = this.verdict(id, cut, now)
    const [record, scope] = [this.holds.get(id), this.scopes.get(id)]
    const refresh = scope?.account?.refresh ?? scope?.bootstrap
    if (hold.awaitingRoom) {
      return false
    }
    if (hold.unknownReset) {
      return false
    }
    if (now < Math.max(hold.resetsAt + (hold.releasedByRoom ? 0 : GRACE_MS), notBefore)) {
      return false
    }
    if (hold.awaitingReading && record && refresh && record.refreshedFor !== hold.resetsAt) {
      if (refresh()) {
        record.refreshedFor = hold.resetsAt
      }
    }
    return !hold.awaitingReading
  }
}

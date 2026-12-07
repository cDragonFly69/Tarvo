import type { AgentSessionStatusSummary } from '../../../../shared/agent-session/agent-session-wire'
import type { UsageLimitContinueIdentity } from '../../../../shared/agent-session/lifecycle/stopping/agent-session-usage-limit-continue'
import type { UsageLimitAccountVerdict } from './structured-agent-session-usage-limit-account-types'
import type { UsageLimitContinueDeps } from './structured-agent-session-usage-limit-continue-deps'
import type { UsageLimitColdCuts } from './structured-agent-session-usage-limit-cold-cuts'
import {
  USAGE_LIMIT_CONTINUE_CHAIN_LIMIT,
  switchFreeIdentity,
  type HostUsageLimitCut,
  type SwitchReset
} from './structured-agent-session-usage-limit-chain'
import { cancelsCut } from './structured-agent-session-usage-limit-disposition'

export async function publishLoadedUsageLimitCuts(
  deps: Pick<UsageLimitContinueDeps, 'sessions' | 'publish'>,
  cold: Pick<UsageLimitColdCuts, 'readForSweep'>
): Promise<void> {
  for (const id of deps.sessions.keys()) {
    const cut = await cold.readForSweep(id)
    if (cut !== 'unreadable' && cut !== null) {
      deps.publish(id)
    }
  }
}

export function usageLimitPublishedState({
  cut,
  schedulable,
  hold,
  choice,
  attempt,
  continuable
}: {
  cut: HostUsageLimitCut & SwitchReset
  schedulable: boolean
  hold: UsageLimitAccountVerdict | undefined
  choice: UsageLimitContinueIdentity | undefined
  attempt: { identity: string; count: number; unconfirmed?: boolean } | undefined
  continuable: boolean
}): AgentSessionStatusSummary['usageLimitContinue'] {
  const state =
    cut.chain >= USAGE_LIMIT_CONTINUE_CHAIN_LIMIT ||
    (attempt?.identity === switchFreeIdentity(cut) && (attempt.count >= 5 || attempt.unconfirmed))
      ? 'failed'
      : cancelsCut(choice, cut)
        ? 'cancelled'
        : continuable
          ? schedulable && !hold?.unknownReset && !hold?.awaitingRoom && !hold?.awaitingReading
            ? 'scheduled'
            : 'waiting'
          : 'off'
  return {
    turnItemId: cut.turnItemId,
    // Zero denotes an unknown reset, never permission to send.
    resetsAt: cut.resetsAt ?? 0,
    ...(hold && !hold.unknownReset && hold.resetsAt !== cut.resetsAt
      ? { continueAt: hold.resetsAt }
      : {}),
    state
  }
}

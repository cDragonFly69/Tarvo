import type { AcpStructuredTurnsDeps } from './acp-turn-dispatch-contract'
import type { AcpTransientRetrySchedule } from './acp-transient-retry-schedule'
import { acpBeginTransientRetry, acpTransientRetryCause } from '../timeline/acp-transient-retry'

export type AcpRetryableSend = { clientMessageId: string }

/** Decide and arm one bounded retry for a transient transport drop on the active send. */
export function beginAcpTransientRetry<TSend extends AcpRetryableSend>(args: {
  lane: AcpStructuredTurnsDeps['lane']
  retries: AcpTransientRetrySchedule<TSend>
  send: TSend
  promptId: string
  attempt: number
  cancelled: boolean
  ended: boolean
  sessionLoss: Error | undefined
  holdsSteers: boolean
  onDue: (nextAttempt: number) => void
}): boolean {
  const maxRetries = args.retries.maxRetries
  const cause =
    !args.cancelled &&
    !args.ended &&
    !args.sessionLoss &&
    !args.holdsSteers &&
    args.attempt < maxRetries
      ? acpTransientRetryCause(args.lane.translator, args.send.clientMessageId)
      : undefined
  if (cause === undefined) {
    return false
  }
  const nextAttempt = args.attempt + 1
  args.lane.apply(
    acpBeginTransientRetry(
      args.lane.translator,
      args.send.clientMessageId,
      nextAttempt,
      maxRetries,
      cause
    )
  )
  args.retries.schedule(args.send, args.promptId, nextAttempt, () => args.onDue(nextAttempt))
  return true
}

/** Settle a retrying send that Stop, a steer or teardown cancelled before resending. */
export function finishCancelledAcpRetry<TSend extends AcpRetryableSend>(
  lane: AcpStructuredTurnsDeps['lane'],
  send: TSend,
  at: number,
  accept: (clientMessageId: string) => void,
  finish: (send: TSend) => void
): void {
  lane.apply(
    lane.translator.promptResult(send.clientMessageId, { stopReason: 'cancelled' }, at, true)
  )
  accept(send.clientMessageId)
  finish(send)
}

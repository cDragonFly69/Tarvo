import type { ContentBlock } from '../generated/acp-protocol.generated'
import { AcpAgentError, AcpConnectionClosedError } from '../transport/acp-errors'
import type { AcpStructuredTurnsDeps } from './acp-turn-dispatch-contract'
import type { AcpTransientRetrySchedule } from './acp-transient-retry-schedule'
import { beginAcpTransientRetry } from './acp-turn-transient-retry'

type PromptSend = { clientMessageId: string; prompt: ContentBlock[] }

/** Send one ACP prompt and settle its reply, including bounded transient retries. */
export function runAcpStructuredTurn<TSend extends PromptSend>(args: {
  deps: AcpStructuredTurnsDeps
  retries: AcpTransientRetrySchedule<TSend>
  send: TSend
  promptId: string
  attempt: number
  isActive: (send: TSend) => boolean
  isStoppedOrSteered: (send: TSend) => boolean
  isEnded: () => boolean
  holdsSteers: () => boolean
  hasQueuedSteers: () => boolean
  cancelForSteer: () => void
  accept: (clientMessageId: string) => void
  finish: (send: TSend, sessionLoss: Error | undefined) => void
  retry: (send: TSend, promptId: string, nextAttempt: number) => void
  settleCancelled: (send: TSend, at: number) => void
  agentFailed: (send: TSend, error: AcpAgentError) => void
}): void {
  const { lane } = args.deps
  // Inject identity only for dialects that echo it on turn events.
  const meta = lane.translator.injectsPromptIdentity
    ? { promptId: args.promptId, requestId: args.promptId }
    : undefined
  const answered = args.deps.connection.prompt(args.send.prompt, meta)
  if (args.hasQueuedSteers()) {
    args.cancelForSteer()
  }
  answered.then(
    (result) => {
      if (!args.isActive(args.send)) {
        return
      }
      const cancelled = args.isStoppedOrSteered(args.send)
      const { clientMessageId } = args.send
      const sessionLoss = lane.translator.failures.takeSessionLoss()
      if (
        beginAcpTransientRetry({
          lane,
          retries: args.retries,
          send: args.send,
          promptId: args.promptId,
          attempt: args.attempt,
          cancelled,
          ended: args.isEnded(),
          sessionLoss,
          holdsSteers: args.holdsSteers(),
          onDue: (nextAttempt) => {
            if (!args.isActive(args.send) || args.isEnded()) {
              return
            }
            if (args.isStoppedOrSteered(args.send) || args.holdsSteers()) {
              args.settleCancelled(args.send, args.deps.now())
              return
            }
            args.retry(args.send, args.promptId, nextAttempt)
          }
        })
      ) {
        return
      }
      lane.apply(lane.translator.promptResult(clientMessageId, result, args.deps.now(), cancelled))
      args.accept(clientMessageId)
      args.finish(args.send, sessionLoss)
    },
    (error: unknown) => {
      if (!args.isActive(args.send) || error instanceof AcpConnectionClosedError) {
        // Connection teardown owns unknown-send settlement.
        return
      }
      if (!(error instanceof AcpAgentError)) {
        // Unreadable replies fail the turn but allow the next send.
        lane.apply(
          lane.translator.promptFailed(
            args.send.clientMessageId,
            error instanceof Error ? error : new Error(String(error)),
            args.deps.now()
          )
        )
        args.accept(args.send.clientMessageId)
        args.finish(args.send, undefined)
        return
      }
      args.agentFailed(args.send, error)
    }
  )
}

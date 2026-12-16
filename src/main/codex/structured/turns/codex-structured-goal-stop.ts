import type {
  AgentSessionCancelOutcome,
  AgentSessionStopOutcome
} from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-stop'
import { isCodexAppServerRequestError } from '../../app-server/codex-app-server-request-error'
import { readRecord } from '../../app-server/codex-item-field-readers'
import { codexMethodUnavailable } from '../catalog/codex-structured-applied-settings'
import type { CodexSession } from '../session-lifecycle/codex-structured-session-state'
import { CODEX_STOP_GRACE_MS } from './codex-request-end-wait'

/** RPC ordering excludes earlier goal handlers, but cannot certify model-tool write quiescence. */
export async function stopCodexGoal(input: {
  session: CodexSession
  stoppedAt: number
  timeoutMs?: number
  graceMs?: number
  current: () => boolean
  interrupt: () => Promise<AgentSessionCancelOutcome>
}): Promise<AgentSessionCancelOutcome> {
  const { session, current } = input
  const deadline = input.stoppedAt + (input.graceMs ?? CODEX_STOP_GRACE_MS)
  const facts: AgentSessionStopOutcome = {
    pause: 'unconfirmed',
    interrupt: 'not-needed',
    root: 'unproven',
    workload: 'unproven',
    errors: []
  }
  let pauseState: AgentSessionStopOutcome['pause'] = 'unconfirmed'
  const pause = async (phaseDeadline: number) => {
    const rpc = (method: string, params: Record<string, unknown>) => {
      if (!current() || session.connection.closed || phaseDeadline <= Date.now()) {
        throw new Error('codex Stop reconciliation unavailable')
      }
      return session.connection.request(method, params, {
        timeoutMs: Math.min(input.timeoutMs ?? 30_000, phaseDeadline - Date.now())
      })
    }
    try {
      const result = readRecord(await rpc('thread/goal/get', { threadId: session.threadId }))
      if (!Object.hasOwn(result, 'goal')) {
        throw new Error('codex goal read did not report a goal')
      }
      if (readRecord(result.goal).status === 'active') {
        await rpc('thread/goal/set', {
          threadId: session.threadId,
          status: 'paused',
          origin: 'user'
        })
      }
      pauseState = 'acknowledged'
    } catch (error) {
      if (
        codexMethodUnavailable(error, 'thread/goal/get') ||
        (isCodexAppServerRequestError(error) &&
          error.method === 'thread/goal/get' &&
          /(?:^|: )goals feature is disabled[.!]?$/i.test(error.message))
      ) {
        pauseState = 'not-needed'
      } else {
        if (pauseState !== 'acknowledged') {
          pauseState = 'unconfirmed'
        }
        facts.errors.push(error)
      }
    }
  }
  // Interrupt the running turn immediately; goal reconciliation runs alongside it so a slow or
  // unsupported goal RPC can never delay stopping model usage.
  const interruptAttempt = (async (): Promise<AgentSessionCancelOutcome> => {
    try {
      if (!current()) {
        throw new Error('codex Stop acquisition ended')
      }
      return await input.interrupt()
    } catch (error) {
      facts.errors.push(error)
      return { cancelled: false }
    }
  })()
  const pauseAttempt = (async () => {
    const firstPhase = Math.min(deadline, Date.now() + Math.max(0, deadline - Date.now()) / 3)
    await pause(firstPhase)
    if (pauseState === 'unconfirmed' && current() && Date.now() < deadline) {
      await pause(deadline)
    }
  })()
  const [outcome] = await Promise.all([interruptAttempt, pauseAttempt])
  facts.pause = pauseState
  if (outcome.cancelled) {
    facts.interrupt = 'accepted'
  } else {
    facts.interrupt = outcome.refusal ? 'unconfirmed' : 'not-needed'
    if (outcome.refusal) {
      facts.errors.push(outcome.refusal)
    }
  }
  return { ...outcome, stop: facts }
}

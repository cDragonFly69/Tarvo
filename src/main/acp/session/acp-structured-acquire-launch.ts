import { AcpLoadHistory } from '../history/acp-history-replay'
import { acpLaneChildWorkDelivery } from '../journal/acp-lane-child-work-delivery'
import { AcpStructuredLane } from '../journal/acp-structured-lane'
import type { AcpStructuredSessionAdapterDeps } from './acp-structured-session-adapter-deps'
import type { ProviderTimelineSink } from '../../native-chat/agent-session-timeline/provider-timeline-plan'
import type { StructuredAgentSessionAcquireInput } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { StructuredAgentSessionLogger } from '../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import type { AcpStructuredLaunch } from '../launch/acp-structured-launch-resolution'
import { acpProcessEnvironment } from '../launch/acp-structured-launch-resolution'
import { acpLaunchConnect } from '../launch/acp-structured-launch-preparation'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'

export function onceRelease(
  release: (() => Promise<void>) | undefined
): (() => Promise<void>) | undefined {
  if (!release) {
    return undefined
  }
  let dispatched = false
  return async () => {
    if (dispatched) {
      return
    }
    dispatched = true
    await release()
  }
}

export async function runWithPreConnectRelease<T>(
  release: (() => Promise<void>) | undefined,
  run: (releaseOnce: (() => Promise<void>) | undefined, markConnected: () => void) => Promise<T>
): Promise<T> {
  const releaseOnce = onceRelease(release)
  let connectInvoked = false
  try {
    return await run(releaseOnce, () => {
      connectInvoked = true
    })
  } catch (error) {
    if (!connectInvoked) {
      void releaseOnce?.().catch(() => undefined)
    }
    throw error
  }
}

/** Connects the agent, giving `launch.release` back if it is never spawned. */
export async function connectAcpLaunch(input: {
  deps: AcpStructuredSessionAdapterDeps
  launch: AcpStructuredLaunch
  closedBeforeSpawn: () => void
  handlers: Parameters<AcpStructuredSessionAdapterDeps['connect']>[1]
}): Promise<AcpStructuredConnection> {
  const { launch } = input
  return runWithPreConnectRelease(launch.release, async (releaseOnce, markConnected) => {
    const connect = await acpLaunchConnect(
      input.deps,
      { release: releaseOnce },
      input.closedBeforeSpawn
    )
    markConnected()
    return connect(
      {
        command: launch.command,
        args: launch.args,
        cwd: launch.cwd,
        ...acpProcessEnvironment(launch)
      },
      input.handlers
    )
  })
}

export function assertAcpSpawnedPid(input: {
  pid: number | undefined
  stderrTail: () => string
  logger: StructuredAgentSessionLogger
  agentName: string
  sessionId: string
  agent: string
  command: string
  cwd: string
  createError: (message: string) => Error
}): number {
  if (input.pid !== undefined) {
    return input.pid
  }
  const stderrTail = input.stderrTail()
  input.logger.warn(`${input.agentName} exited before spawn completed`, {
    scope: 'acp-spawn-exit',
    sessionId: input.sessionId,
    agent: input.agent,
    cwd: input.cwd,
    stderrTail
  })
  throw input.createError(stderrTail || `${input.command} could not be started`)
}

export function createAcpAcquireLane(input: {
  sink: ProviderTimelineSink
  sessionId: string
  agentName: string
  generation: string
  providerSessionId: string
  attaching: boolean
  spec: AcpStructuredLaunch['spec']
  deps: AcpStructuredSessionAdapterDeps
  events: StructuredAgentSessionAcquireInput['events']
  now: () => number
  currentModel: () => string | undefined
  childStops: ConstructorParameters<typeof AcpStructuredLane>[0]['childStops']
  logger: StructuredAgentSessionLogger
  onInputAccepted: (clientMessageId: string) => void
  forceClose: (sessionId: string, reason: string) => void
  slot: {
    lane: AcpStructuredLane | null
    reattaching: boolean
    history: AcpLoadHistory | null
  }
  early: (() => void)[]
}) {
  const lane = new AcpStructuredLane({
    sink: input.sink,
    sessionId: input.sessionId,
    agent: input.spec.agent,
    agentName: input.agentName,
    generation: input.generation,
    providerSessionId: input.providerSessionId,
    dialect: input.spec.dialect,
    now: input.now,
    currentModel: input.currentModel,
    childStops: input.childStops,
    ...acpLaneChildWorkDelivery(input.deps, input.sessionId, input.events),
    logger: input.logger,
    onInputAccepted: input.onInputAccepted,
    onFailed: (reason) =>
      input.forceClose(
        input.sessionId,
        `Tavro stopped ${input.agentName} after its chat journal refused a write (${reason})`
      )
  })
  input.slot.lane = lane
  input.slot.reattaching = input.attaching
  input.slot.history =
    input.attaching && input.spec.historyCatchUp
      ? new AcpLoadHistory(input.providerSessionId, () =>
          input.logger.warn(`${input.agentName} chat did not catch up on turns made outside it`, {
            scope: 'acp-history-catch-up',
            sessionId: input.sessionId,
            reason: 'replay-too-large'
          })
        )
      : null
  if (input.attaching) {
    lane.translator.beginLoad()
  }
  for (const deliver of input.early.splice(0)) {
    deliver()
  }
  return lane
}

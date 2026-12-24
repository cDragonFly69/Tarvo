import { AcpLoadHistory } from '../history/acp-history-replay'
import { acpLaneChildWorkDelivery } from '../journal/acp-lane-child-work-delivery'
import { AcpStructuredLane } from '../journal/acp-structured-lane'
import type { AcpStructuredSessionAdapterDeps } from './acp-structured-session-adapter-deps'
import type { ProviderTimelineSink } from '../../native-chat/agent-session-timeline/provider-timeline-plan'
import type { StructuredAgentSessionAcquireInput } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { isSafeDshApiKeyEnv } from '../../cc-switch/cc-switch-dsh-api-key-env'
import { agentSessionAccountHomePath } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { StructuredAgentSessionLogger } from '../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import {
  prepareShieldLaunch,
  type PreparedShieldLaunch
} from '../../security/shield/shield-session-launch'
import type { AcpStructuredLaunch } from '../launch/acp-structured-launch-resolution'

export async function prepareAcpShieldLaunch(
  launch: AcpStructuredLaunch,
  processEnv: { env?: Record<string, string> }
): Promise<{ shield: PreparedShieldLaunch; runtimeCwd: string }> {
  const extraAllowedEnvKeys = launch.shieldExtraEnvKeys?.filter(isSafeDshApiKeyEnv)
  const shield = await prepareShieldLaunch({
    agent: launch.spec.agent,
    accountKey:
      agentSessionAccountHomePath(launch.launchedAccountHome ?? null) ??
      processEnv.env?.ANTIGRAVITY_HOME ??
      processEnv.env?.GEMINI_HOME ??
      processEnv.env?.DSH_HOME ??
      processEnv.env?.GROK_HOME,
    workspacePaths: launch.cwd ? [launch.cwd] : [],
    ...(extraAllowedEnvKeys && extraAllowedEnvKeys.length > 0 ? { extraAllowedEnvKeys } : {})
  })
  return { shield, runtimeCwd: shield.mapPath(launch.cwd) }
}

export function buildShieldedAcpSpawnSpec(
  launch: AcpStructuredLaunch,
  processEnv: { env?: Record<string, string> },
  shield: PreparedShieldLaunch
) {
  return {
    command: launch.command,
    args: launch.args,
    cwd: launch.cwd,
    ...processEnv,
    ...(shield.enabled && Object.keys(shield.envOverlay).length > 0
      ? { env: { ...processEnv.env, ...shield.envOverlay } }
      : {})
  }
}

export function logAcpShieldFailure(
  logger: StructuredAgentSessionLogger,
  input: {
    message: string
    scope: string
    sessionId: string
    agent: string
    shieldEnabled: boolean
    hostCwd?: string
    runtimeCwd: string
    stderrTail?: string
    error?: unknown
  }
): void {
  logger.warn(input.message, {
    scope: input.scope,
    sessionId: input.sessionId,
    agent: input.agent,
    shieldEnabled: input.shieldEnabled,
    ...(input.hostCwd ? { hostCwd: input.hostCwd } : {}),
    runtimeCwd: input.runtimeCwd,
    ...(input.stderrTail !== undefined ? { stderrTail: input.stderrTail } : {}),
    ...(input.error !== undefined ? { error: input.error } : {})
  })
}

export function spawnShieldedAcpConnection<T>(input: {
  shield: PreparedShieldLaunch
  launch: AcpStructuredLaunch
  processEnv: { env?: Record<string, string> }
  logger: StructuredAgentSessionLogger
  agentName: string
  sessionId: string
  runtimeCwd: string
  connect: () => T
}): Promise<T> {
  try {
    return Promise.resolve(input.shield.run(input.connect))
  } catch (error) {
    logAcpShieldFailure(input.logger, {
      message: `${input.agentName} failed to spawn under shield`,
      scope: 'acp-shield-spawn',
      sessionId: input.sessionId,
      agent: input.launch.spec.agent,
      shieldEnabled: input.shield.enabled,
      hostCwd: input.launch.cwd,
      runtimeCwd: input.runtimeCwd,
      error
    })
    return input.shield.dispose().then(() => {
      throw error
    })
  }
}

export function assertAcpSpawnedPid(input: {
  pid: number | undefined
  stderrTail: () => string
  logger: StructuredAgentSessionLogger
  agentName: string
  sessionId: string
  agent: string
  command: string
  shieldEnabled: boolean
  runtimeCwd: string
  createError: (message: string) => Error
}): number {
  if (input.pid !== undefined) {
    return input.pid
  }
  const stderrTail = input.stderrTail()
  logAcpShieldFailure(input.logger, {
    message: `${input.agentName} exited before spawn completed`,
    scope: 'acp-spawn-exit',
    sessionId: input.sessionId,
    agent: input.agent,
    shieldEnabled: input.shieldEnabled,
    runtimeCwd: input.runtimeCwd,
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

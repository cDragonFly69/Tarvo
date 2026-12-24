// Publish and track the child before handshaking so startup cancellation can reach it.

import { initializeAcpStructuredSession } from './start/acp-structured-handshake'
import '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import type {
  AgentSessionAcquisition,
  StructuredAgentSessionAcquireInput
} from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { providerTimelineSink } from '../../native-chat/agent-session-timeline/provider-timeline-plan'
import { providerSpawnedProcessIdentity } from '../../provider-process/provider-spawned-process-identity'
import { acpClientInfo } from '../launch/acp-client-info'
import * as childState from './children/acp-structured-child'
import type { AcpSessionEvent } from '../protocol/acp-session-events'
import type { AcpStructuredConnection } from '../process/acp-structured-connection'
import { acpAgentName } from './acp-structured-agent-definitions'
import type { AcpStructuredLane } from '../journal/acp-structured-lane'
import { NO_ACP_CHILD_STOPS } from '../turns/acp-structured-child-stop'
import {
  acpLaunchConnect,
  prepareAcpStructuredLaunch
} from '../launch/acp-structured-launch-preparation'
import { acpProcessEnvironment } from '../launch/acp-structured-launch-resolution'
import { SharedToolProcessSession } from '../../runtime/agent-session/environment/shared-tool-process-callers'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import { acpLaunchPermission } from '../launch/acp-launch-permission-modes'
import { AcpStructuredPrompts } from '../requests/acp-structured-prompts'
import { acpRunRequests, acpToolFreeRun, stopAtToolWork } from './acp-tool-free-run'
import { withAcpUrlElicitation } from '../requests/acp-url-elicitation'
import type { AcpLoadHistory } from '../history/acp-history-replay'
import { asReattachHistory } from '../history/acp-reattach-history'
import { reportsAcpOptions, routeAcpSessionEvent } from '../timeline/acp-session-event-routing'
import type { AcpStructuredSessionAdapterDeps } from './acp-structured-session-adapter-deps'
import type { AcpStructuredTurnsDeps } from '../turns/acp-turn-dispatch-contract'
import { createStructuredAgentSessionLogger } from '../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import {
  assertAcpSpawnedPid,
  buildShieldedAcpSpawnSpec,
  createAcpAcquireLane,
  prepareAcpShieldLaunch,
  spawnShieldedAcpConnection
} from './acp-structured-acquire-shield'

const MAX_EARLY_FRAMES = 2_048

export async function acquireAcpStructuredSession(input: {
  acquire: StructuredAgentSessionAcquireInput
  deps: AcpStructuredSessionAdapterDeps
  generation: string
  /** Checked until spawn; afterward `track` gives cancellation the connection. */
  abandoned: () => boolean
  track: (connection: AcpStructuredConnection) => void
  onExit: (session: childState.AcpStructuredChild | null) => void
  /** Protocol loss may precede process exit; null means startup has not produced a session. */
  onConnectionLost: (session: childState.AcpStructuredChild | null, error: Error) => void
  onSettled: AcpStructuredTurnsDeps['settle']
  forceClose: (sessionId: string, reason: string) => void
  /** Like `forceClose`, and its running turn ends interrupted at once. */
  interrupt: (sessionId: string, reason: string) => void
}): Promise<{
  acquisition: AgentSessionAcquisition
  session: childState.AcpStructuredChild
}> {
  const { acquire, deps, generation } = input
  const agentName = acpAgentName(deps.spec.agent)
  const logger = deps.logger ?? createStructuredAgentSessionLogger()
  const sessionId = acquire.identity.sessionId
  const now = deps.now ?? Date.now
  const events = acquire.events
  const sink = events ? providerTimelineSink(events) : null
  if (!sink) {
    throw new AgentSessionPreSpawnError(new Error(`${deps.spec.agent} chats need a journal sink`))
  }
  const closedBeforeSpawn = () => {
    if (input.abandoned()) {
      throw new AgentSessionPreSpawnError(new Error(`${agentName} was closed before it started`))
    }
  }
  closedBeforeSpawn()
  const { launch, acquire: run } = acpToolFreeRun(
    await prepareAcpStructuredLaunch(deps, input.acquire, closedBeforeSpawn),
    input.acquire
  )
  // The chat's account home pins its backend.
  const { spec } = launch
  let session: childState.AcpStructuredChild | null = null
  const slot: {
    lane: AcpStructuredLane | null
    reattaching: boolean
    history: AcpLoadHistory | null
  } = { lane: null, reattaching: false, history: null }
  const options = new AcpStructuredOptions(spec.dialect)
  const launchPermission = acpLaunchPermission(spec, launch.fullAccess, run.permissionMode)
  const prompts = new AcpStructuredPrompts(
    () => slot.lane,
    () => childState.isAcpReadySession(session) && session.turns?.acceptsRequests === true
  )
  const early: (() => void)[] = []
  const whenLane = (deliver: () => void): void => {
    if (slot.lane) {
      deliver()
    } else if (early.length < MAX_EARLY_FRAMES) {
      early.push(deliver)
    }
  }
  const connect = await acpLaunchConnect(deps, launch, closedBeforeSpawn)
  const processEnv = acpProcessEnvironment(launch)
  const { shield, runtimeCwd } = await prepareAcpShieldLaunch(launch, processEnv)
  let sharedTools: SharedToolProcessSession | null = null
  const connection: AcpStructuredConnection = await spawnShieldedAcpConnection({
    shield,
    launch,
    processEnv,
    logger,
    agentName,
    sessionId,
    runtimeCwd,
    connect: () =>
      connect(buildShieldedAcpSpawnSpec(launch, processEnv, shield), {
        clientInfo: acpClientInfo(spec),
        clientCapabilities: withAcpUrlElicitation(spec.dialect.clientCapabilities),
        retryBusyPrompts: spec.agent === 'omp',
        ...(spec.signIn ? { signIn: spec.signIn } : {}),
        ...acpRunRequests(launch, () => session, prompts),
        onExtensionNotification: (method, params) =>
          whenLane(() => {
            if (slot.reattaching) {
              slot.history?.keep(method, params)
            }
            slot.lane?.apply(
              slot.lane.translator.notification(
                method,
                slot.reattaching ? asReattachHistory(params) : params,
                now()
              )
            )
          }),
        onDiagnostic: (message) =>
          deps.logger?.warn('ACP agent protocol diagnostic', {
            scope: 'acp-diagnostic',
            sessionId,
            message
          }),
        onClose: (error) => {
          session?.historyCatchUp?.abort()
          input.onConnectionLost(session, error)
        },
        onExit: () => {
          void shield.dispose()
          sharedTools?.end()
          session?.historyCatchUp?.abort()
          input.onExit(session)
        }
      })
  })
  // Until the process exits, only its session's tools can name the chat.
  sharedTools = SharedToolProcessSession.forLaunch(spec, launch.env, launch.version)
  if (!spec.permissionModeConfig) {
    options.applied.set('permissionMode', launch.fullAccess ? 'full-access' : 'ask')
  }
  // From here, cancellation closes this connection even before exit is proven.
  input.track(connection)
  stopAtToolWork(launch, connection, (reason) => input.interrupt(sessionId, reason))
  connection.subscribe((event: AcpSessionEvent) =>
    whenLane(() => {
      if (slot.lane) {
        if (slot.reattaching) {
          slot.history?.keep(
            'session/update',
            event.kind === 'known' ? event.notification : event.raw
          )
        }
        routeAcpSessionEvent({ lane: slot.lane, options }, event, now(), slot.reattaching)
        if (
          event.kind === 'known' &&
          event.notification.update.sessionUpdate === 'available_commands_update'
        ) {
          events?.publish()
        }
      }
      if (
        childState.isAcpReadySession(session) &&
        !session.ended &&
        event.kind === 'known' &&
        reportsAcpOptions(event.notification.update)
      ) {
        deps.onEvent?.({
          type: 'options-reported',
          sessionId,
          fence: acquire.fence,
          acquisitionGeneration: generation,
          reportedOptions: options.observedCurrent(launchPermission.permissionModes),
          catalogListing: { models: options.read().models }
        })
      }
    })
  )
  const identity = providerSpawnedProcessIdentity(
    acquire,
    `${spec.agent} ACP agent`,
    deps.readProcessStartTime
  )
  const makeLane = (providerSessionId: string, attaching = false): AcpStructuredLane =>
    createAcpAcquireLane({
      sink,
      sessionId,
      agentName,
      generation,
      providerSessionId,
      attaching,
      spec,
      deps,
      events,
      now,
      logger,
      slot,
      early,
      forceClose: input.forceClose,
      currentModel: () => options.read().current.model,
      childStops: () => session?.childStops ?? NO_ACP_CHILD_STOPS,
      onInputAccepted: (clientMessageId) => {
        if (childState.isAcpReadySession(session)) {
          session.turns?.accept(clientMessageId)
        }
      }
    })
  await connection.spawned
  const pid = assertAcpSpawnedPid({
    pid: connection.pid,
    stderrTail: () => connection.stderrTail(),
    logger,
    agentName,
    sessionId,
    agent: spec.agent,
    command: launch.command,
    shieldEnabled: shield.enabled,
    runtimeCwd,
    createError: (message) => new AgentSessionPreSpawnError(new Error(message))
  })
  await identity.onSpawned(pid)
  const process = await identity.read(pid)
  const child: childState.AcpStructuredChild = {
    events,
    sessionId,
    fence: acquire.fence,
    acquisitionGeneration: generation,
    spec,
    cwd: launch.cwd,
    ...launchPermission,
    connection,
    lane: null,
    turns: null,
    options,
    prompts,
    childStops: undefined,
    closeRequested: false,
    failureClose: null,
    journalClosed: null,
    ended: false,
    exitObservedAt: null,
    open: (signal) =>
      initializeAcpStructuredSession({
        acquire: run,
        signal,
        deps,
        generation,
        launch,
        mapPath: shield.mapPath,
        connection,
        options,
        prompts,
        child,
        abandoned: () => signal.aborted,
        lanes: {
          create: makeLane,
          clear: () => {
            slot.lane = null
            slot.history = null
          },
          finishLoad: () => {
            slot.reattaching = false
            const replayed = slot.history?.frames() ?? null
            slot.history = null
            return replayed
          }
        },
        onSettled: input.onSettled,
        onSessionLost: (error) => input.onConnectionLost(child, error)
      })
        // Before the first turn, so no tool of this session runs without its identity.
        .then((opened) => sharedTools?.publishFor(opened) ?? opened),
    dispose: () => {
      child.historyCatchUp?.abort()
      slot.lane?.dispose()
      early.length = 0
    }
  }
  session = child
  childState.assertAcpStartingSession(child, input.abandoned)
  return {
    acquisition: {
      process,
      acquisitionGeneration: generation,
      // The chat keeps the home this launch moved it to.
      ...(launch.launchedAccountHome ? { movedAccountHome: launch.launchedAccountHome } : {})
    },
    session: child
  }
}

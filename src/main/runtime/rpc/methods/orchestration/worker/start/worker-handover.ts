import type { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import type { TavroRuntimeService } from '../../../../../tavro-runtime'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import type { RpcContext } from '../../../../core'
import type { WorkerStartInput } from './worker-start-input'
import { chatAssigneeSessionId } from '../../../../../orchestration/workers/lifecycle/chat-assignee'
import { resolveStructuredWorkerForDispatch } from '../../structured-workers/orchestration-structured-worker-lifecycle'
import { workerTaskTitle } from '../../../../../orchestration/workers/identity/worker-identity'
import { workerLaunchSelection } from '../../../../../orchestration/workers/launch/worker-launch-observation'
import { getRemoteDispatch } from '../../../../../orchestration/db/remote-owned/remote-dispatch-records'
import { handoverReasonOf } from '../../../../../orchestration/db/worker-dispatch/worker-handover'
import { cleanupSupersededWorker } from './worker-handover-cleanup'
import type {
  WorkerHandover,
  WorkerHandoverReason,
  WorkerHandoverTarget
} from '../../../../../../../shared/workers/worker-handover'

type HandoverSourceParams = Pick<
  WorkerStartInput,
  'supersede' | 'handoverFrom' | 'retryOf' | 'origin'
>

/** The old Dispatch a new start supersedes: explicit flags, a retry, else a stopped worker of the item. */
export function resolveWorkerHandoverSource(
  db: OrchestrationDb,
  params: HandoverSourceParams
): { dispatchId: string; explicit: boolean } | null {
  const explicit = params.supersede ?? params.handoverFrom
  if (params.supersede && params.handoverFrom && params.supersede !== params.handoverFrom) {
    throw new OrchestrationError(
      'invalid_argument',
      '--supersede and --handover-from must name the same Dispatch. No effects were applied.',
      { effectsApplied: false }
    )
  }
  if (params.retryOf && explicit && params.retryOf !== explicit) {
    throw new OrchestrationError(
      'invalid_argument',
      '--supersede must match --retry-of when both are given. No effects were applied.',
      { effectsApplied: false }
    )
  }
  const named = explicit ?? params.retryOf
  if (named) {
    const known =
      db.getDispatchContextById(named) ??
      db.getFederatedDispatch(named) ??
      getRemoteDispatch(db, named)
    if (!known) {
      throw new OrchestrationError(
        'dispatch_not_found',
        `Dispatch ${named} was not found to hand over from. No effects were applied.`,
        { effectsApplied: false }
      )
    }
    return { dispatchId: named, explicit: Boolean(explicit) }
  }
  if (!params.origin?.startsWith('bot-item:')) {
    return null
  }
  const candidate = db.findItemHandoverCandidate(params.origin)
  return candidate ? { dispatchId: candidate.dispatchId, explicit: false } : null
}

function parseStartOptions(raw: string | undefined): {
  agent: string | null
  model: string | null
  effort: string | null
  terminal: string | null
} {
  if (!raw) {
    return { agent: null, model: null, effort: null, terminal: null }
  }
  try {
    const parsed = JSON.parse(raw) as { agent?: unknown; launch?: unknown; terminal?: unknown }
    const launch = workerLaunchSelection(parsed.launch)
    const text = (value: unknown): string | null =>
      typeof value === 'string' && value.trim() ? value.trim() : null
    return {
      agent: launch.agent ?? text(parsed.agent),
      model: launch.model,
      effort: launch.effort,
      terminal: text(parsed.terminal)
    }
  } catch {
    return { agent: null, model: null, effort: null, terminal: null }
  }
}

function effectTerminalId(raw: string): string | null {
  try {
    const effects = JSON.parse(raw) as unknown
    if (!Array.isArray(effects)) {
      return null
    }
    for (const effect of effects) {
      if (
        effect &&
        typeof effect === 'object' &&
        'kind' in effect &&
        effect.kind === 'terminal' &&
        'id' in effect &&
        typeof effect.id === 'string'
      ) {
        return effect.id
      }
    }
  } catch {
    return null
  }
  return null
}

export function buildWorkerHandoverTarget(
  db: OrchestrationDb,
  dispatchId: string,
  params: Pick<WorkerStartInput, 'providerId' | 'taskTitle'>
): WorkerHandoverTarget | null {
  const dispatch = db.getDispatchContextById(dispatchId)
  const worker = db.getWorkerDispatch(dispatchId)
  if (!dispatch && !worker) {
    return null
  }
  const structured = resolveStructuredWorkerForDispatch(db, dispatchId)
  const options = parseStartOptions(worker?.start_options)
  const federated = db.getFederatedDispatch(dispatchId)
  const title =
    workerTaskTitle(dispatch ? db.getTask(dispatch.task_id) : undefined) ?? params.taskTitle
  const sessionId =
    structured?.sessionId ??
    chatAssigneeSessionId(dispatch?.assignee_handle) ??
    dispatch?.assignee_tavro_session_id ??
    null
  const terminalId =
    worker?.agent_terminal_handle ??
    (worker ? effectTerminalId(worker.effects) : null) ??
    options.terminal ??
    null
  return {
    dispatchId,
    ...(sessionId ? { sessionId } : {}),
    ...(terminalId ? { terminalId } : {}),
    ...(title ? { title } : {}),
    ...(options.agent ? { agent: options.agent } : {}),
    ...(params.providerId ? { providerId: params.providerId } : {}),
    ...(options.model ? { model: options.model } : {}),
    ...(options.effort ? { effort: options.effort } : {}),
    ...(worker?.worktree_id ? { worktreeId: worker.worktree_id } : {}),
    host: federated ? 'remote' : 'local',
    ...(federated ? { hostEnvironmentId: federated.environment_id } : {})
  }
}

function reasonOf(
  db: OrchestrationDb,
  dispatchId: string,
  explicit: boolean
): WorkerHandoverReason {
  const dispatch = db.getDispatchContextById(dispatchId)
  const worker = db.getWorkerDispatch(dispatchId)
  const task = dispatch ? db.getTask(dispatch.task_id) : undefined
  return handoverReasonOf(
    {
      workerState: worker?.state ?? null,
      dispatchStatus: dispatch?.status ?? null,
      lastFailure: dispatch?.last_failure ?? null,
      lastError: worker?.last_error ?? null,
      result: task?.result ?? null
    },
    explicit
  )
}

/** Records the handover on the old worker and cleans up its session; safe to call once per start. */
export async function applyWorkerHandover(args: {
  runtime: TavroRuntimeService
  db: OrchestrationDb
  oldDispatchId: string
  newDispatchId: string
  explicit: boolean
  params: Pick<WorkerStartInput, 'providerId' | 'taskTitle'>
  mutation: RpcContext['orchestrationMutation']
}): Promise<WorkerHandover | null> {
  const { runtime, db, oldDispatchId, newDispatchId } = args
  if (!oldDispatchId || !newDispatchId || oldDispatchId === newDispatchId) {
    return null
  }
  if (!db.getWorkerDispatch(oldDispatchId)) {
    return null
  }
  const existing = db.getWorkerHandover(oldDispatchId)
  if (existing) {
    return existing
  }
  const newWorker = db.getWorkerDispatch(newDispatchId)
  if (!newWorker || newWorker.state === 'failed' || newWorker.state === 'abandoned') {
    return null
  }
  const target = buildWorkerHandoverTarget(db, newDispatchId, args.params)
  if (!target) {
    return null
  }
  const handover: WorkerHandover = {
    handedOverTo: target,
    reason: reasonOf(db, oldDispatchId, args.explicit),
    at: Date.now()
  }
  if (!db.recordWorkerHandover(oldDispatchId, handover)) {
    return db.getWorkerHandover(oldDispatchId)
  }
  await cleanupSupersededWorker({
    runtime,
    db,
    oldDispatchId,
    mutation: args.mutation
  })
  return handover
}

/** Validates an explicit or named handover target before the new start creates anything. */
export function assertStartHandover(db: OrchestrationDb, input: HandoverSourceParams): void {
  resolveWorkerHandoverSource(db, input)
}

/** Applies the handover after a successful start and merges the receipt fields the caller adds. */
export async function withStartHandover(
  runtime: TavroRuntimeService,
  db: OrchestrationDb,
  input: HandoverSourceParams | undefined,
  params: Pick<WorkerStartInput, 'providerId' | 'taskTitle'>,
  receipt: unknown,
  mutation: RpcContext['orchestrationMutation'],
  extra?: Record<string, unknown>
): Promise<unknown> {
  const base = receipt && typeof receipt === 'object' ? { ...receipt, ...extra } : receipt
  if (!input || !receipt || typeof receipt !== 'object' || !('dispatchId' in receipt)) {
    return base
  }
  const source = resolveWorkerHandoverSource(db, input)
  const dispatchId = typeof receipt.dispatchId === 'string' ? receipt.dispatchId : null
  if (!source || !dispatchId) {
    return base
  }
  const handover = await applyWorkerHandover({
    runtime,
    db,
    oldDispatchId: source.dispatchId,
    newDispatchId: dispatchId,
    explicit: source.explicit,
    params,
    mutation
  })
  return handover && base && typeof base === 'object' ? { ...base, handover } : base
}

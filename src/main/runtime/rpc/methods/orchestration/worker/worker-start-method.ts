import { resolveWorkerStartReadinessTimeoutMs } from '../../../../../../shared/orchestration/orchestration-timing-budgets'
import { stopHelperAfterStart } from './worker-stop'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import type { z } from 'zod'
import type { RpcContext } from '../../../core'
import { defineOrchestrationMethod } from '../access/orchestration-method-access'
import { startFederatedWorker } from '../../../../orchestration/legacy-remote-home/federated-worker-start'
import { startLocalWorker } from './start/local-worker-start'
import type { WorkerFollowUp } from './follow-up/worker-follow-up-placement'
import { withWorkerStartNext } from '../receipt-next'
import { WorkerStartParams } from '../../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import { checkedWorkerRoute } from '../../bots-worker-route'
import { checkedWorkerOrigin } from '../../bots-items-worker-origin'
import { decideStartMode, noteTerminalFallbackOnItem } from './start/worker-chat-lineage'
import { withKeepOpenDefault } from './start/worker-keep-open-default'
import { withTerminalUsage } from './start/worker-start-terminal-usage'
import { assertStartHandover, withStartHandover } from './start/worker-handover'
import { prepareWorkerStart } from './start/worker-start-prepare'

export { prepareWorkerStart }
import {
  linkWorkerToQuestion,
  openQuestionReminder,
  withOpenQuestion,
  withQuestionLink
} from './start/worker-question-link'

type WorkerStartContext = Pick<
  RpcContext,
  'runtime' | 'orchestrationMutation' | 'orchestrationCompatibilityEvidence' | 'orchestrationCaller'
>

export const ORCHESTRATION_WORKER_START_METHODS = [
  defineOrchestrationMethod({
    name: 'orchestration.workerStart',
    access: {
      kind: 'writes',
      caller: 'from',
      server: 'on',
      targets: {
        task: 'task',
        parent: 'task',
        deps: 'task',
        run: 'run',
        retryOf: 'dispatch',
        supersede: 'dispatch',
        handoverFrom: 'dispatch',
        terminal: 'worker',
        adoptTaskId: 'task'
      }
    },
    requires: ['accounts'],
    permission: 'workspace',
    params: WorkerStartParams,
    handler: async (params, ctx) => startWorker(params, ctx)
  })
]

/** worker-start, and a follow-up sent to a finished worker, which is worker-start run for the sender. */
export async function startWorker(
  startParams: z.infer<typeof WorkerStartParams>,
  ctx: WorkerStartContext,
  startFollowUp?: WorkerFollowUp
): Promise<unknown> {
  const { runtime, orchestrationMutation, orchestrationCaller } = ctx
  if (startParams.origin !== undefined && startParams.on) {
    throw new OrchestrationError(
      'invalid_argument',
      "--item can't be combined with --on: worker-start --item starts workers on this computer, where the item is. No effects were applied.",
      { effectsApplied: false }
    )
  }
  const checked =
    startParams.origin !== undefined
      ? await checkedWorkerOrigin(startParams.origin, ctx, startFollowUp?.of)
      : undefined
  const input = checked ? { ...startParams, origin: checked.origin } : startParams
  const prepared = await prepareWorkerStart(
    input.reuseRoute ? { ...input, ...(await checkedWorkerRoute(input.reuseRoute, ctx)) } : input,
    ctx,
    startFollowUp
  )
  const { params, followUp, coordinator, bindRun, helperCreator, taskDeps, existingTask, withRun } =
    prepared
  const db = runtime.getOrchestrationDb()
  const handoverInput = startFollowUp ? undefined : input
  if (handoverInput) {
    assertStartHandover(db, handoverInput)
  }
  const questionLink =
    params.forQuestion !== undefined
      ? linkWorkerToQuestion(db, params.forQuestion, coordinator, params.on !== undefined)
      : undefined
  const linkedParams =
    questionLink && !questionLink.linked ? { ...params, forQuestion: undefined } : params
  const reminder =
    params.forQuestion === undefined ? openQuestionReminder(db, coordinator) : undefined
  const withLink = <T>(started: T): T =>
    withOpenQuestion(reminder, withQuestionLink(questionLink, started))
  const { mode, chatLineage } = decideStartMode(runtime, db, params, orchestrationCaller, followUp)
  if (params.on) {
    // Remote workers are terminal-only; carry the mode receipt to explain structured-preference fallback.
    const receipt = await startFederatedWorker({
      params: linkedParams,
      runtime,
      db,
      bindRunId: () => bindRun().run.id,
      task: existingTask,
      taskDeps,
      orchestrationMutation,
      callerSession: orchestrationCaller
    })
    await stopHelperAfterStart(runtime, receipt, orchestrationMutation)
    const placed = await withStartHandover(
      runtime,
      db,
      handoverInput,
      linkedParams,
      receipt,
      orchestrationMutation,
      { mode }
    )
    return withLink(withRun(withKeepOpenDefault(runtime, params.worktree, placed)))
  }
  const receipt = await startLocalWorker({
    params: {
      ...linkedParams,
      timeoutMs: resolveWorkerStartReadinessTimeoutMs(params.timeoutMs)
    },
    runtime,
    db,
    bindRun: () => bindRun().run,
    taskDeps,
    coordinator,
    callerSession: orchestrationCaller,
    existingTask,
    orchestrationMutation,
    mode,
    chatLineage,
    helperCreator,
    followUp
  })
  await stopHelperAfterStart(runtime, receipt, orchestrationMutation)
  const handed = await withStartHandover(
    runtime,
    db,
    handoverInput,
    linkedParams,
    receipt,
    orchestrationMutation
  )
  const note = { itemUid: checked?.itemUid, chatLineage, terminal: params.terminal }
  void noteTerminalFallbackOnItem(runtime, note, handed).catch(warnItemNote)
  const next = withKeepOpenDefault(runtime, params.worktree, withWorkerStartNext(handed))
  const started = withTerminalUsage(runtime, withLink(withRun(next)))
  return checked && started && typeof started === 'object'
    ? { ...started, linkedItem: checked.linkedItem }
    : started
}

function warnItemNote(error: unknown): void {
  console.warn('[orchestration] item fallback note failed', error)
}

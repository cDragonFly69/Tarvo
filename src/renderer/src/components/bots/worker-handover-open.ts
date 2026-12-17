// Opens the replacement worker a superseded worker was handed over to, reusing the worker tab focus.
import { botHostTarget, botTarget } from '@/lib/bot-hosts'
import { openOrchestrationWorker } from '@/lib/open-orchestration-worker'
import type { Bot } from '../../../../shared/bot-types'
import type { WorkerHandover } from '../../../../shared/workers/worker-handover'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host/execution-host'

export function workerHandoverOpenerForTarget(
  handover: WorkerHandover,
  fallbackTarget: RuntimeClientTarget
): (() => void) | null {
  const target = handover.handedOverTo
  if (!target.dispatchId) {
    return null
  }
  const hostTarget = target.hostEnvironmentId
    ? botHostTarget(toRuntimeExecutionHostId(target.hostEnvironmentId))
    : fallbackTarget
  return () =>
    openOrchestrationWorker(
      {
        dispatchId: target.dispatchId,
        title: target.title ?? target.model ?? target.dispatchId,
        worktreeId: target.worktreeId ?? null,
        chatSessionId: target.sessionId ?? null,
        ...(target.host ? { host: target.host } : {})
      },
      hostTarget
    )
}

export function workerHandoverOpener(bot: Bot, handover: WorkerHandover): (() => void) | null {
  return workerHandoverOpenerForTarget(handover, botTarget(bot))
}

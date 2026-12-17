// Resolves the handover banner for the subsession currently open, by exact session/dispatch identity.
import type { WorkerHandover } from '../../../../../shared/workers/worker-handover'

type HandoverWorker = {
  dispatchId?: string
  chatSessionId?: string | null
  handover?: WorkerHandover | null
}

type HandoverChat = { running: readonly HandoverWorker[]; finished: readonly HandoverWorker[] }

export type SubsessionWorkerIdentity = {
  sessionId?: string | null
  dispatchId?: string | null
  terminalId?: string | null
}

function present(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

export function subsessionWorkerHandover(
  chats: readonly HandoverChat[],
  identity: SubsessionWorkerIdentity
): WorkerHandover | null {
  const sessionId = present(identity.sessionId)
  const dispatchId = present(identity.dispatchId)
  const terminalId = present(identity.terminalId)
  if (!sessionId && !dispatchId && !terminalId) {
    return null
  }
  for (const chat of chats) {
    for (const worker of [...chat.running, ...chat.finished]) {
      const handover = worker.handover
      if (!handover) {
        continue
      }
      const target = handover.handedOverTo
      // Never label the replacement session or workspace as the worker that was handed over.
      if (
        worker.dispatchId === target.dispatchId ||
        (dispatchId && target.dispatchId === dispatchId) ||
        (sessionId && target.sessionId === sessionId) ||
        (terminalId && target.terminalId === terminalId)
      ) {
        continue
      }
      if (
        (sessionId && worker.chatSessionId === sessionId) ||
        (dispatchId && worker.dispatchId === dispatchId)
      ) {
        return handover
      }
    }
  }
  return null
}

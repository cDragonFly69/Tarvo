// A worker that was superseded by another worker: who took over and why, stored on the old worker.

export const WORKER_HANDOVER_REASONS = ['quota-paused', 'waiting', 'failed', 'superseded'] as const
export type WorkerHandoverReason = (typeof WORKER_HANDOVER_REASONS)[number]

export type WorkerHandoverTarget = {
  dispatchId: string
  /** The replacement worker's structured chat session, when it has one. */
  sessionId?: string | null
  /** The replacement worker's terminal handle, when it has one. */
  terminalId?: string | null
  title?: string | null
  agent?: string | null
  providerId?: string | null
  providerLabel?: string | null
  model?: string | null
  effort?: string | null
  worktreeId?: string | null
  host?: 'local' | 'remote'
  hostEnvironmentId?: string | null
}

export type WorkerHandover = {
  handedOverTo: WorkerHandoverTarget
  reason: WorkerHandoverReason
  at: number
}

function optionalText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) {
    return value
  }
  return typeof value === 'string' ? value : undefined
}

/** Parses the durable handover record; malformed or missing data reads as no handover. */
export function parseWorkerHandover(raw: string | null | undefined): WorkerHandover | null {
  if (!raw) {
    return null
  }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') {
    return null
  }
  const record = value as Record<string, unknown>
  const targetValue = record.handedOverTo
  if (!targetValue || typeof targetValue !== 'object') {
    return null
  }
  const target = targetValue as Record<string, unknown>
  if (
    typeof target.dispatchId !== 'string' ||
    !target.dispatchId.trim() ||
    !WORKER_HANDOVER_REASONS.includes(record.reason as WorkerHandoverReason) ||
    typeof record.at !== 'number' ||
    !Number.isFinite(record.at)
  ) {
    return null
  }
  const fields = [
    'sessionId',
    'terminalId',
    'title',
    'agent',
    'providerId',
    'providerLabel',
    'model',
    'effort',
    'worktreeId',
    'hostEnvironmentId'
  ] as const
  const parsedTarget: Record<string, unknown> = { dispatchId: target.dispatchId }
  for (const field of fields) {
    if (field in target) {
      const text = optionalText(target[field])
      if (text === undefined) {
        return null
      }
      parsedTarget[field] = text
    }
  }
  if ('host' in target) {
    if (target.host !== undefined && target.host !== null) {
      if (target.host !== 'local' && target.host !== 'remote') {
        return null
      }
    }
    parsedTarget.host = target.host
  }
  return {
    handedOverTo: parsedTarget as WorkerHandoverTarget,
    reason: record.reason as WorkerHandoverReason,
    at: record.at
  }
}

export function isHandedOver(worker: { handover?: WorkerHandover | null }): boolean {
  return Boolean(worker.handover)
}

import type { AgentSessionRecord } from '../agent-session-record'

export type UsageLimitContinueIdentity = {
  turnItemId: string
  resetsAt: number
  cancelled?: boolean
}

export function isOptionalUsageLimitContinueCancel(
  value: unknown
): value is UsageLimitContinueIdentity | undefined {
  return (
    value === undefined ||
    (typeof value === 'object' &&
      value !== null &&
      'turnItemId' in value &&
      typeof value.turnItemId === 'string' &&
      value.turnItemId.length > 0 &&
      'resetsAt' in value &&
      typeof value.resetsAt === 'number' &&
      Number.isFinite(value.resetsAt) &&
      (!('cancelled' in value) ||
        value.cancelled === undefined ||
        typeof value.cancelled === 'boolean'))
  )
}

export function cancelAgentSessionUsageLimitContinue(
  record: AgentSessionRecord,
  cut: UsageLimitContinueIdentity
): AgentSessionRecord {
  return record.usageLimitContinueCancel?.turnItemId === cut.turnItemId &&
    record.usageLimitContinueCancel.resetsAt === cut.resetsAt &&
    record.usageLimitContinueCancel.cancelled === cut.cancelled
    ? record
    : { ...record, usageLimitContinueCancel: cut, updatedAt: Date.now() }
}

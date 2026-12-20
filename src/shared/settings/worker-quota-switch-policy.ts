// How Tavro reacts when a worker stops on quota: upscale within the same engine, any route, or ask.

export const WORKER_QUOTA_SWITCH_POLICIES = ['smart', 'auto', 'ask'] as const

export type WorkerQuotaSwitchPolicy = (typeof WORKER_QUOTA_SWITCH_POLICIES)[number]

export const DEFAULT_WORKER_QUOTA_SWITCH_POLICY: WorkerQuotaSwitchPolicy = 'smart'

export function isWorkerQuotaSwitchPolicy(value: unknown): value is WorkerQuotaSwitchPolicy {
  return typeof value === 'string' && WORKER_QUOTA_SWITCH_POLICIES.includes(value as never)
}

export function resolveWorkerQuotaSwitchPolicy(
  settings: { workerQuotaSwitchPolicy?: unknown } | null | undefined
): WorkerQuotaSwitchPolicy {
  return isWorkerQuotaSwitchPolicy(settings?.workerQuotaSwitchPolicy)
    ? settings.workerQuotaSwitchPolicy
    : DEFAULT_WORKER_QUOTA_SWITCH_POLICY
}

export type WorkerQuotaSwitchSettings = {
  /** What happens when a worker stops on quota: same-family auto, any-available auto, or ask first. */
  workerQuotaSwitchPolicy?: WorkerQuotaSwitchPolicy
}

// The one place worker identity metadata is normalized and formatted for every bot surface.
import { formatAgentTypeLabel } from '../agent-status/presentation/agent-type-label'

export type WorkerIdentityFields = {
  /** The agent / CLI id, e.g. `claude`, `codex`, `antigravity`. */
  agent?: string | null
  /** Resolved provider or account name (`xsj-1000`, `kernex`, …). */
  provider?: string | null
  /** Raw CC Switch route provider id, resolved to `provider` by the UI. */
  routeProviderId?: string | null
  model?: string | null
  effort?: string | null
  elapsedSeconds?: number | null
  elapsed?: string | null
  workspace?: string | null
  task?: string | null
}

const IGNORED_FIELDS = new Set(['unknown', '--', '-', 'default', 'none', 'null', 'undefined'])

/** A trimmed value worth showing, or undefined for blank/placeholder noise. */
export function workerIdentityField(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  if (!trimmed || IGNORED_FIELDS.has(trimmed.toLowerCase())) {
    return undefined
  }
  return trimmed
}

/** Compact elapsed: `45s`, `4m`, `1h`. */
export function formatWorkerElapsed(seconds: number | null | undefined): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) {
    return undefined
  }
  const totalSeconds = Math.max(0, Math.floor(seconds))
  if (totalSeconds < 60) {
    return `${totalSeconds}s`
  }
  const minutes = Math.floor(totalSeconds / 60)
  if (minutes < 60) {
    return `${minutes}m`
  }
  return `${Math.floor(minutes / 60)}h`
}

function isPositiveTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/** Elapsed seconds between a worker's start and its end (or `now` while it runs).
 *  Non-positive timestamps are missing sentinels, never 1970 epoch starts. */
export function workerElapsedSeconds(input: {
  startedAt?: number | null
  settledAt?: number | null
  now?: number
}): number | null {
  if (!isPositiveTimestamp(input.startedAt)) {
    return null
  }
  const end =
    input.settledAt === null || input.settledAt === undefined
      ? (input.now ?? Date.now())
      : input.settledAt
  if (!isPositiveTimestamp(end)) {
    return null
  }
  return Math.max(0, (end - input.startedAt) / 1000)
}

/** Provider/account name, falling back to the agent CLI name (Claude, Codex, Antigravity). */
export function workerIdentityProvider(identity: WorkerIdentityFields): string | undefined {
  const provider = workerIdentityField(identity.provider)
  if (provider) {
    return provider
  }
  const agent = workerIdentityField(identity.agent)
  return agent ? formatAgentTypeLabel(agent) : undefined
}

export type WorkerIdentityParts = {
  provider?: string
  model?: string
  effort?: string
  elapsed?: string
}

export function workerIdentityParts(identity: WorkerIdentityFields): WorkerIdentityParts {
  const provider = workerIdentityProvider(identity)
  const model = workerIdentityField(identity.model)
  const effort = workerIdentityField(identity.effort)
  const elapsed =
    workerIdentityField(identity.elapsed) ?? formatWorkerElapsed(identity.elapsedSeconds)
  return {
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(elapsed ? { elapsed } : {})
  }
}

/** Compact identity micro-label: `Provider · Model · Effort · Elapsed`, missing parts omitted. */
export function workerIdentitySubtitle(identity: WorkerIdentityFields): string {
  const parts = workerIdentityParts(identity)
  return [parts.provider, parts.model, parts.effort, parts.elapsed]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

/** Identity without elapsed, for rows that show time separately. */
export function workerIdentityBadge(identity: WorkerIdentityFields): string {
  const parts = workerIdentityParts(identity)
  return [parts.provider, parts.model, parts.effort]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

/** Full attribution for hover tooltips: task, identity, workspace. */
export function workerIdentityTooltip(identity: WorkerIdentityFields): string {
  const task = workerIdentityField(identity.task)
  const subtitle = workerIdentitySubtitle(identity)
  const workspace = workerIdentityField(identity.workspace)
  return [task, subtitle, workspace ? `Workspace: ${workspace}` : undefined]
    .filter((line): line is string => Boolean(line))
    .join('\n')
}

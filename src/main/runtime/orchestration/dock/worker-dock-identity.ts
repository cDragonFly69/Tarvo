// Launch and session-route metadata for a worker dock row, normalized for its identity label.
import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { isStructuredWorkerHandle } from '../../../../shared/orchestration/workers/structured-worker-handle'
import type { OrchestrationDb } from '../db/orchestration-db'
import { workerLaunchSelection } from '../workers/launch/worker-launch-observation'
import {
  resolveStructuredWorkerIdentity,
  structuredWorkerSession
} from '../terminal-authority/structured-sessions/structured-worker-authority'

const WorkerDockLaunch = lazyZodSchema(() =>
  z.object({
    name: z.string().optional(),
    launch: z.unknown().optional(),
    agent: z.string().optional(),
    resolvedWorktreeId: z.string().nullish()
  })
)

export type WorkerDockLaunchOptions = {
  name?: string
  launch?: unknown
  agent?: string
  resolvedWorktreeId?: string | null
}

export function workerDockLaunchOptions(value: unknown): WorkerDockLaunchOptions {
  try {
    return WorkerDockLaunch.parse(JSON.parse(typeof value === 'string' ? value : '{}'))
  } catch {
    return {}
  }
}

export function workerDockTextOption(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** Route metadata a structured worker's own session record carries, when readable. */
export function workerDockSessionRoute(
  db: OrchestrationDb,
  handle: unknown
): { routeProviderId: string | null; model: string | null; effort: string | null } {
  const empty = { routeProviderId: null, model: null, effort: null }
  if (typeof handle !== 'string' || !isStructuredWorkerHandle(handle)) {
    return empty
  }
  try {
    const identity = resolveStructuredWorkerIdentity(handle, db)
    if (!identity) {
      return empty
    }
    const running = structuredWorkerSession(identity)
    if (running.kind === 'unverifiable') {
      return empty
    }
    const record = running.record
    const route = record.ccSwitch?.route
    return {
      routeProviderId: route?.providerId ?? null,
      model: workerDockTextOption(record.options?.model) ?? route?.model ?? null,
      effort: workerDockTextOption(record.options?.effort) ?? route?.effort ?? null
    }
  } catch {
    return empty
  }
}

export function workerDockIdentity(db: OrchestrationDb, row: Record<string, unknown>) {
  const launch = workerDockLaunchOptions(row.start_options)
  const selection = workerLaunchSelection(launch.launch)
  const route = workerDockSessionRoute(db, row.agent_terminal_handle)
  return {
    launch,
    selection,
    name: row.display_name ?? launch.name ?? launch.agent ?? 'Worker',
    model: route.model ?? selection.model,
    agent: selection.agent ?? launch.agent ?? null,
    routeProviderId: route.routeProviderId,
    effort: route.effort ?? selection.effort,
    worktreeId: workerDockTextOption(row.worktree_id) ?? launch.resolvedWorktreeId ?? null
  }
}

import { useMemo } from 'react'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { useNow } from '@/lib/window-activity/use-now'
import { selectOrchestrationWorkerWorkspaceLabel } from '@/lib/orchestration-worker-workspace-label'
import {
  workerElapsedSeconds,
  workerIdentityBadge,
  workerIdentityField,
  workerIdentityProvider,
  workerIdentitySubtitle,
  workerIdentityTooltip,
  type WorkerIdentityFields
} from '../../../../shared/workers/worker-identity'
import { useWorkerProviderName } from './worker-provider-name'

export type WorkerIdentitySource = {
  agent?: string | null
  /** Raw CC Switch route provider id, resolved to a provider / account name. */
  routeProviderId?: string | null
  /** Already-resolved provider label, overriding route lookup. */
  provider?: string | null
  model?: string | null
  effort?: string | null
  startedAt?: number | null
  /** End time for a settled worker; undefined while it runs. */
  settledAt?: number | null
  /** True while the worker runs, so elapsed ticks with the shared clock. */
  live?: boolean
  /** Pause the ticking clock while hidden. */
  visible?: boolean
  workspaceId?: string | null
  workspace?: string | null
  task?: string | null
  /** Callers showing only the badge (`excludeElapsed`) never need a ticking clock. */
  excludeElapsed?: boolean
}

export type WorkerIdentityView = {
  provider?: string
  subtitle: string
  badge: string
  tooltip: string
  elapsedSeconds: number | null
  workspace: string | null
}

/** The single renderer-side resolution for a worker identity label: route lookup, workspace and clock. */
export function useWorkerIdentityView(source: WorkerIdentitySource): WorkerIdentityView {
  const resolvedProvider = useWorkerProviderName(
    source.agent,
    source.model,
    source.provider ? null : source.routeProviderId
  )
  const workspaceFromStore = useAppStore((state) =>
    source.workspaceId && !source.workspace
      ? selectOrchestrationWorkerWorkspaceLabel(state, source.workspaceId)
      : null
  )
  const ticking = Boolean(source.live) && source.excludeElapsed !== true && source.visible !== false
  const now = useNow(1_000, ticking)
  const started =
    typeof source.startedAt === 'number' &&
    Number.isFinite(source.startedAt) &&
    source.startedAt > 0
  const settled =
    typeof source.settledAt === 'number' &&
    Number.isFinite(source.settledAt) &&
    source.settledAt > 0
  const hasElapsed = started && source.excludeElapsed !== true && (source.live === true || settled)
  const elapsedSeconds = hasElapsed
    ? workerElapsedSeconds({
        startedAt: source.startedAt,
        settledAt: source.live ? null : source.settledAt,
        now
      })
    : null
  const fields: WorkerIdentityFields = {
    agent: source.agent,
    provider: source.provider ?? resolvedProvider,
    model: source.model,
    effort: source.effort,
    elapsedSeconds,
    workspace: source.workspace ?? workspaceFromStore,
    task: source.task
  }
  const provider = workerIdentityProvider(fields)
  const subtitle = workerIdentitySubtitle(fields)
  const badge = workerIdentityBadge(fields)
  const tooltip = workerIdentityTooltip(fields)
  const workspace = workerIdentityField(fields.workspace) ?? null
  return useMemo(
    () => ({ provider, subtitle, badge, tooltip, elapsedSeconds, workspace }),
    [provider, subtitle, badge, tooltip, elapsedSeconds, workspace]
  )
}

export function workerIdentityClassName(className?: string): string {
  return cn('min-w-0 text-2xs text-muted-foreground', className)
}

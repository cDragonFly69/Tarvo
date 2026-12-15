// Resolves each dispatched chat session's effective route so dispatch rows show provider, model and effort.
import { useEffect, useState } from 'react'
import { ccSwitchAppForWorker } from '@/components/worker-identity/worker-provider-name'
import type { CcSwitchSelection } from '../../../../../shared/cc-switch/cc-switch-types'
import type { BotDispatchEntry } from './bot-dispatches-model'

export type DispatchRouteIdentity = {
  provider?: string
  routeProviderId?: string
  model?: string
  effort?: string
}

const identities = new Map<string, DispatchRouteIdentity>()
const pending = new Map<string, Promise<DispatchRouteIdentity | null>>()

function routeIdentityFromSelection(selection: CcSwitchSelection): DispatchRouteIdentity {
  const effective = selection.effectiveRoute
  const route = selection.route
  const provider = effective?.providerLabel?.trim() || undefined
  const routeProviderId = effective?.providerId ?? route?.providerId ?? undefined
  const model = effective?.modelId ?? route?.model ?? undefined
  const effort = effective?.effort ?? route?.effort ?? selection.defaultEffort ?? undefined
  return {
    ...(provider ? { provider } : {}),
    ...(routeProviderId ? { routeProviderId } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {})
  }
}

function loadRouteIdentity(
  sessionId: string,
  entry: BotDispatchEntry
): Promise<DispatchRouteIdentity | null> {
  const api = window.api?.ccSwitch
  if (!api || !ccSwitchAppForWorker(entry.agentType, entry.model)) {
    return Promise.resolve(null)
  }
  const running = pending.get(sessionId)
  if (running) {
    return running
  }
  const request = api
    .selection(sessionId)
    .then((selection) => {
      const identity = routeIdentityFromSelection(selection)
      identities.set(sessionId, identity)
      return identity
    })
    .catch(() => null)
    .finally(() => {
      pending.delete(sessionId)
    })
  pending.set(sessionId, request)
  return request
}

function routeMap(entries: readonly BotDispatchEntry[]): Map<string, DispatchRouteIdentity> {
  return new Map(
    entries.flatMap((entry) => {
      const identity = entry.sessionId ? identities.get(entry.sessionId) : undefined
      return identity ? [[entry.id, identity] as const] : []
    })
  )
}

function sameRouteMap(
  a: ReadonlyMap<string, DispatchRouteIdentity>,
  b: ReadonlyMap<string, DispatchRouteIdentity>
): boolean {
  if (a.size !== b.size) {
    return false
  }
  for (const [key, value] of a) {
    if (b.get(key) !== value) {
      return false
    }
  }
  return true
}

export function useDispatchRouteIdentities(
  entries: readonly BotDispatchEntry[]
): ReadonlyMap<string, DispatchRouteIdentity> {
  const [routes, setRoutes] = useState<ReadonlyMap<string, DispatchRouteIdentity>>(() => new Map())
  useEffect(() => {
    let cancelled = false
    const reads = entries.flatMap((entry) => {
      const sessionId = entry.sessionId
      if (!sessionId || identities.has(sessionId)) {
        return []
      }
      return [loadRouteIdentity(sessionId, entry)]
    })
    const commit = (): void => {
      const next = routeMap(entries)
      setRoutes((previous) => (sameRouteMap(previous, next) ? previous : next))
    }
    if (reads.length === 0) {
      commit()
      return
    }
    void Promise.all(reads).then(() => {
      if (!cancelled) {
        commit()
      }
    })
    return () => {
      cancelled = true
    }
  }, [entries])
  return routes
}

export function dispatchIdentity(
  entry: BotDispatchEntry,
  routes: ReadonlyMap<string, DispatchRouteIdentity>
): {
  agent: string | null
  routeProviderId: string | null
  provider: string | null
  model: string | null
  effort: string | null
  startedAt: number | null
  settledAt: number | null
  live: boolean
  workspaceId: string
  task: string
} {
  const route = routes.get(entry.id)
  return {
    agent: entry.agentType,
    routeProviderId: route?.routeProviderId ?? entry.routeProviderId ?? null,
    provider: route?.provider ?? entry.providerLabel ?? null,
    model: route?.model ?? entry.model ?? null,
    effort: route?.effort ?? entry.effort ?? null,
    startedAt: entry.startedAt ?? null,
    settledAt: entry.settledAt ?? null,
    live: entry.bucket !== 'completed',
    workspaceId: entry.worktreeId,
    task: entry.title
  }
}

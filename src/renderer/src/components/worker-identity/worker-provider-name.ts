// Resolves a worker's CC Switch route provider id to its provider / account name once per app.
import { useEffect, useSyncExternalStore } from 'react'
import {
  isCcSwitchApp,
  type CcSwitchApp,
  type CcSwitchProvider
} from '../../../../shared/cc-switch/cc-switch-types'

let names: ReadonlyMap<string, string> = new Map()
const listeners = new Set<() => void>()
const loadedApps = new Set<CcSwitchApp>()
const pending = new Set<CcSwitchApp>()

function publish(values: readonly CcSwitchProvider[]): void {
  const next = new Map(names)
  for (const provider of values) {
    if (typeof provider?.id === 'string' && typeof provider?.name === 'string') {
      const name = provider.name.trim()
      if (name) {
        next.set(provider.id, name)
      }
    }
  }
  names = next
  for (const listener of listeners) {
    listener()
  }
}

function ensureProviderCatalog(app: CcSwitchApp): void {
  if (loadedApps.has(app) || pending.has(app) || typeof window === 'undefined') {
    return
  }
  const api = window.api?.ccSwitch
  if (!api) {
    return
  }
  pending.add(app)
  void Promise.allSettled([api.accounts(app), api.list(app)])
    .then((results) => {
      for (const result of results) {
        if (result.status === 'fulfilled' && Array.isArray(result.value)) {
          publish(result.value)
        }
      }
      loadedApps.add(app)
    })
    .finally(() => {
      pending.delete(app)
    })
}

/** The CC Switch app a worker's agent or model belongs to, if any. */
export function ccSwitchAppForWorker(
  agent: string | null | undefined,
  model?: string | null
): CcSwitchApp | undefined {
  if (isCcSwitchApp(agent)) {
    return agent
  }
  if (agent === 'claude-agent-teams') {
    return 'claude'
  }
  if (agent === 'gemini') {
    return 'antigravity'
  }
  const text = `${model ?? ''}`.toLowerCase()
  if (/gpt|codex|^o[134](?:[-.]|$)/.test(text)) {
    return 'codex'
  }
  if (/claude|opus|sonnet|haiku/.test(text)) {
    return 'claude'
  }
  if (/gemini/.test(text)) {
    return 'antigravity'
  }
  return undefined
}

function readableProviderId(providerId: string): string | undefined {
  const opaque =
    /^ccs-[a-f0-9]{64}$/.test(providerId) || /^(?:antigravity-)?account:/.test(providerId)
  return opaque ? undefined : providerId
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function readNames(): ReadonlyMap<string, string> {
  return names
}

/** `xsj-1000` for a routed worker, or undefined when the id is opaque and not yet resolved. */
export function useWorkerProviderName(
  agent: string | null | undefined,
  model: string | null | undefined,
  routeProviderId: string | null | undefined
): string | undefined {
  const current = useSyncExternalStore(subscribe, readNames, readNames)
  const app = ccSwitchAppForWorker(agent, model)
  useEffect(() => {
    if (app && routeProviderId) {
      ensureProviderCatalog(app)
    }
  }, [app, routeProviderId])
  if (!routeProviderId) {
    return undefined
  }
  return current.get(routeProviderId) ?? readableProviderId(routeProviderId)
}

/** Test hook: clear the module cache between cases. */
export function resetWorkerProviderNamesForTests(): void {
  names = new Map()
  loadedApps.clear()
  pending.clear()
}

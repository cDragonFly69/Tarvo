import { useSyncExternalStore } from 'react'
import type { ClaudeProxyGuardState } from '../../../../shared/network/managed-network'

export type ClaudeProxyGuardBridge = {
  getClaudeProxyGuardState?: () => Promise<ClaudeProxyGuardState>
  recheckClaudeProxyGuard?: () => Promise<ClaudeProxyGuardState>
  trustClaudeProxyEgress?: () => Promise<ClaudeProxyGuardState>
  switchClaudeProxyToSystem?: (suggestedUrl?: string) => Promise<ClaudeProxyGuardState>
  clearClaudeProxyBlockedLog?: () => Promise<ClaudeProxyGuardState>
  onClaudeProxyGuardChange?: (callback: (state: ClaudeProxyGuardState) => void) => () => void
}

type GuardSnapshot = {
  proxyGuard: ClaudeProxyGuardState | null
  guardError: boolean
  pending: 'recheck' | 'clear' | 'trust' | 'switch' | null
}

const initial: GuardSnapshot = { proxyGuard: null, guardError: false, pending: null }

function createGuardStore(api: ClaudeProxyGuardBridge) {
  let snapshot = initial
  let revision = 0
  const listeners = new Set<() => void>()
  let unsubscribe: (() => void) | undefined

  function publish(update: Partial<GuardSnapshot>) {
    snapshot = { ...snapshot, ...update }
    for (const listener of listeners) {
      listener()
    }
  }

  function receive(proxyGuard: ClaudeProxyGuardState) {
    revision++
    publish({ proxyGuard, guardError: false })
  }

  // A pushed transition supersedes even a command reply that was already in flight.
  async function read(
    pending: GuardSnapshot['pending'],
    request?: () => Promise<ClaudeProxyGuardState>
  ) {
    if (!request || snapshot.pending) {
      return
    }
    const started = ++revision
    if (pending) {
      publish({ pending })
    }
    try {
      const next = await request()
      if (started === revision) {
        receive(next)
      }
    } catch (error) {
      if (started === revision) {
        publish({ guardError: true })
      }
      console.warn('Claude proxy guard update failed', error)
    } finally {
      if (pending && snapshot.pending === pending) {
        publish({ pending: null })
      }
    }
  }

  function refreshProxyGuard() {
    void read(null, api.getClaudeProxyGuardState)
  }

  function onVisibilityChange() {
    if (document.visibilityState !== 'hidden') {
      refreshProxyGuard()
    }
  }

  function subscribe(listener: () => void) {
    listeners.add(listener)
    if (listeners.size === 1) {
      unsubscribe = api.onClaudeProxyGuardChange?.(receive)
      window.addEventListener('focus', refreshProxyGuard)
      document.addEventListener('visibilitychange', onVisibilityChange)
    }
    refreshProxyGuard()
    return () => {
      listeners.delete(listener)
      if (!listeners.size) {
        revision++
        unsubscribe?.()
        window.removeEventListener('focus', refreshProxyGuard)
        document.removeEventListener('visibilitychange', onVisibilityChange)
        snapshot = initial
      }
    }
  }

  return {
    subscribe,
    getSnapshot: () => snapshot,
    refreshProxyGuard,
    recheckProxyGuard: () => void read('recheck', api.recheckClaudeProxyGuard),
    clearBlockedLog: () => void read('clear', api.clearClaudeProxyBlockedLog),
    trustEgress: () => void read('trust', api.trustClaudeProxyEgress),
    switchToSystemProxy: () => {
      const change = api.switchClaudeProxyToSystem
      const url = snapshot.proxyGuard?.suggestedSystemProxyUrl
      if (change && url) {
        void read('switch', () => change(url))
      }
    }
  }
}

const stores = new WeakMap<ClaudeProxyGuardBridge, ReturnType<typeof createGuardStore>>()
const inactive = createGuardStore({})
const skipSubscription = () => () => {}

function guardStore(api: ClaudeProxyGuardBridge | undefined) {
  if (!api) {
    return inactive
  }
  const existing = stores.get(api)
  if (existing) {
    return existing
  }
  const store = createGuardStore(api)
  stores.set(api, store)
  return store
}

export function useClaudeProxyGuard(api: ClaudeProxyGuardBridge | undefined, visible = true) {
  const store = guardStore(visible ? api : undefined)
  const { proxyGuard, pending, guardError } = useSyncExternalStore(
    store === inactive ? skipSubscription : store.subscribe,
    store.getSnapshot
  )
  return {
    proxyGuard,
    guardError,
    recheckingProxyGuard: pending === 'recheck',
    clearingBlockedLog: pending === 'clear',
    trustingEgress: pending === 'trust',
    switchingSystemProxy: pending === 'switch',
    refreshProxyGuard: store.refreshProxyGuard,
    recheckProxyGuard: store.recheckProxyGuard,
    clearBlockedLog: store.clearBlockedLog,
    trustEgress: store.trustEgress,
    switchToSystemProxy: store.switchToSystemProxy
  }
}

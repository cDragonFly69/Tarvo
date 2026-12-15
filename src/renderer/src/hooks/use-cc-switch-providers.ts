import { useEffect, useSyncExternalStore } from 'react'
import type {
  CcSwitchApi,
  CcSwitchApp,
  CcSwitchProvider
} from '../../../shared/cc-switch/cc-switch-types'

type State = { providers: CcSwitchProvider[]; error: string | null; loading: boolean }
const empty: State = { providers: [], error: null, loading: false }
const disabled = { snapshot: () => empty, subscribe: () => () => {}, refresh: () => {} }

function createProviderList(api: CcSwitchApi, app: CcSwitchApp) {
  let state = empty
  let pending: Promise<void> | undefined
  const parts: CcSwitchProvider[][] = [[], []]
  const listeners = new Set<() => void>()
  function publish(next: State) {
    state = next
    for (const notify of listeners) {
      notify()
    }
  }
  function refresh() {
    if (pending) {
      return
    }
    const update = async (load: Promise<CcSwitchProvider[]>, index: number) => {
      const rows = await load
      parts[index] = rows
      publish({ ...state, providers: parts.flat() })
    }
    pending = Promise.allSettled([update(api.accounts(app), 0), update(api.list(app), 1)]).then(
      (results) => {
        pending = undefined
        const errors = results.flatMap((result) =>
          result.status === 'rejected'
            ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
            : []
        )
        publish({ ...state, error: errors.join('\n') || null, loading: false })
      }
    )
    publish({ ...state, loading: true })
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) {
        window.addEventListener('focus', refresh)
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          window.removeEventListener('focus', refresh)
        }
      }
    },
    refresh
  }
}

const lists = new WeakMap<CcSwitchApi, Map<CcSwitchApp, ReturnType<typeof createProviderList>>>()
function providerList(api: CcSwitchApi, app: CcSwitchApp) {
  let entries = lists.get(api)
  if (!entries) {
    entries = new Map()
    lists.set(api, entries)
  }
  let entry = entries.get(app)
  if (!entry) {
    entry = createProviderList(api, app)
    entries.set(app, entry)
  }
  return entry
}

export function useCcSwitchProviders(app: CcSwitchApp | undefined) {
  const api = window.api?.ccSwitch
  const entry = app && api ? providerList(api, app) : disabled
  const state = useSyncExternalStore(entry.subscribe, entry.snapshot, entry.snapshot)
  useEffect(() => entry.refresh(), [entry])
  return { ...state, refresh: entry.refresh }
}

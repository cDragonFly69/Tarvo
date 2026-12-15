import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CcSwitchApi,
  CcSwitchApp,
  CcSwitchProvider
} from '../../../shared/cc-switch/cc-switch-types'
import { subscribeProviderAccountSync } from '@/lib/provider-accounts/provider-account-sync'

const catalogs = new Map<CcSwitchApp, CcSwitchProvider[]>()
type CatalogLoad = {
  tick: number
  promise: Promise<{ providers: CcSwitchProvider[]; error: string | null }>
}
const burstLoads = new Map<CcSwitchApp, CatalogLoad>()
let burstTick = 0
let burstScheduled = false

function errorMessage(cause: unknown): string {
  return (cause instanceof Error ? cause.message : String(cause)).replace(
    /^Error invoking remote method '[^']+': Error: /,
    ''
  )
}

function currentBurstTick(): number {
  if (!burstScheduled) {
    burstScheduled = true
    queueMicrotask(() => {
      burstTick += 1
      burstScheduled = false
    })
  }
  return burstTick
}

function loadCcSwitchProviders(api: CcSwitchApi, app: CcSwitchApp) {
  const tick = currentBurstTick()
  const existing = burstLoads.get(app)
  if (existing?.tick === tick) {
    return existing.promise
  }
  const promise = Promise.allSettled([
    Promise.resolve().then(() => api.accounts(app)),
    Promise.resolve().then(() => api.list(app))
  ]).then((results) => {
    const providers = results.flatMap((result) =>
      result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : []
    )
    const errors = results.flatMap((result) =>
      result.status === 'rejected' ? [errorMessage(result.reason)] : []
    )
    catalogs.set(app, providers)
    return { providers, error: errors.length ? errors.join('\n') : null }
  })
  burstLoads.set(app, { tick, promise })
  return promise
}

export function useCcSwitchProviders(app: CcSwitchApp | undefined) {
  const [providers, setProviders] = useState<CcSwitchProvider[]>(() =>
    app ? (catalogs.get(app) ?? []) : []
  )
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const refreshCurrent = useRef<() => void>(() => {})
  const revision = useRef(0)
  const refresh = useCallback(() => refreshCurrent.current(), [])
  useEffect(() => {
    const api = app ? window.api?.ccSwitch : undefined
    let disposed = false
    setProviders(app ? (catalogs.get(app) ?? []) : [])
    setError(null)
    setLoading(false)
    if (!api || !app) {
      return
    }
    const read = () => {
      const request = ++revision.current
      setLoading(true)
      void loadCcSwitchProviders(api, app)
        .then(({ providers: next, error: nextError }) => {
          if (!disposed && request === revision.current) {
            setProviders(next)
            setError(nextError)
            setLoading(false)
          }
        })
        .catch((cause: unknown) => {
          if (!disposed && request === revision.current) {
            setError(errorMessage(cause))
            setLoading(false)
          }
        })
    }
    refreshCurrent.current = read
    read()
    window.addEventListener('focus', read)
    const unsubscribeAccountSync = subscribeProviderAccountSync((event) => {
      if (event.kind === 'account-switched' && event.provider === app) {
        read()
      }
    })
    return () => {
      disposed = true
      refreshCurrent.current = () => {}
      window.removeEventListener('focus', read)
      unsubscribeAccountSync()
    }
  }, [app])
  return { providers, error, loading, refresh }
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchSelection
} from '../../../shared/cc-switch/cc-switch-types'

const catalogs = new Map<CcSwitchApp, CcSwitchProvider[]>()
const selectionListeners = new Set<(sessionId: string, selection: CcSwitchSelection) => void>()

export function subscribeCcSwitchSelection(
  listener: (sessionId: string, selection: CcSwitchSelection) => void
): () => void {
  selectionListeners.add(listener)
  return () => selectionListeners.delete(listener)
}

export function publishCcSwitchSelection(sessionId: string, selection: CcSwitchSelection): void {
  for (const listener of selectionListeners) {
    listener(sessionId, selection)
  }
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
      const cached = catalogs.get(app) ?? []
      const parts = [cached.filter((p) => p.subscription), cached.filter((p) => !p.subscription)]
      const update = async (load: Promise<CcSwitchProvider[]>, index: number) => {
        const rows = await load
        if (!disposed && request === revision.current) {
          parts[index] = rows
          setProviders(parts.flat())
        }
        return rows
      }
      void Promise.allSettled([update(api.accounts(app), 0), update(api.list(app), 1)])
        .then((results) => {
          if (!disposed && request === revision.current) {
            const next = results.flatMap((result) =>
              result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : []
            )
            catalogs.set(app, next)
            setProviders(next)
            const errors = results.flatMap((result) =>
              result.status === 'rejected'
                ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
                : []
            )
            setError(errors.length ? errors.join('\n') : null)
          }
        })
        .catch((cause: unknown) => {
          if (!disposed && request === revision.current) {
            setError(
              (cause instanceof Error ? cause.message : String(cause)).replace(
                /^Error invoking remote method '[^']+': Error: /,
                ''
              )
            )
          }
        })
        .finally(() => {
          if (!disposed && request === revision.current) {
            setLoading(false)
          }
        })
    }
    refreshCurrent.current = read
    read()
    window.addEventListener('focus', read)
    return () => {
      disposed = true
      refreshCurrent.current = () => {}
      window.removeEventListener('focus', read)
    }
  }, [app])
  return { providers, error, loading, refresh }
}

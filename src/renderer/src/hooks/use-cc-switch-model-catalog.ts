import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CcSwitchApp, CcSwitchModel } from '../../../shared/cc-switch/cc-switch-types'
import {
  emptyOfficialModelCatalog,
  officialModelCatalogStore
} from './official-model-catalog-store'

export function useCcSwitchModelCatalog(
  app: CcSwitchApp | undefined,
  providerId: string | undefined
) {
  return useModelCatalog(app, providerId)
}

export function useOfficialModelCatalog(app: CcSwitchApp | undefined, brand?: string) {
  const api = window.api?.ccSwitch
  const store = app && api ? officialModelCatalogStore(api) : null
  const selectedBrand = brand ?? (app === 'claude' ? 'anthropic' : 'openai')
  const snapshot = useCallback(
    () => store?.snapshot(selectedBrand) ?? emptyOfficialModelCatalog,
    [store, selectedBrand]
  )
  const subscribe = useCallback(
    (listener: () => void) => store?.subscribe(selectedBrand, listener) ?? (() => {}),
    [store, selectedBrand]
  )
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  const reload = useCallback(() => {
    if (app) {
      void store?.ensure(app, selectedBrand)
    }
  }, [store, app, selectedBrand])
  const refresh = useCallback(() => {
    if (app) {
      void store?.ensure(app, selectedBrand, true)
    }
  }, [store, app, selectedBrand])
  useEffect(reload, [reload])
  return { ...state, reload, refresh }
}

const modelSnapshots = new Map<string, { models: CcSwitchModel[]; expires: number }>()
const requests = new Map<string, Promise<CcSwitchModel[]>>()
export function cachedProviderModels(app: CcSwitchApp, providerId: string) {
  const snapshot = modelSnapshots.get(`${app}:${providerId}`)
  return snapshot && snapshot.expires > Date.now() ? snapshot.models : undefined
}

function useModelCatalog(app: CcSwitchApp | undefined, providerId?: string) {
  const key = `${app}:${providerId}`
  const enabled = Boolean(providerId?.startsWith('ccs-'))
  const cached = app && providerId && enabled ? cachedProviderModels(app, providerId) : undefined
  const [revision, setRevision] = useState(0)
  const forceRefreshKey = useRef<string | null>(null)
  const [state, setState] = useState<{
    key: string
    models: CcSwitchModel[]
    error: string | null
    loading: boolean
  } | null>(null)
  const refresh = useCallback(() => {
    forceRefreshKey.current = key
    setRevision((value) => value + 1)
  }, [key])
  const reload = useCallback(() => {
    setRevision((value) => value + 1)
  }, [])
  useEffect(() => {
    const api = window.api?.ccSwitch
    if (!app || !api || !providerId || !enabled) {
      return
    }
    let disposed = false
    const previous = cachedProviderModels(app, providerId) ?? []
    setState({ key, models: previous, error: null, loading: true })
    const refresh = forceRefreshKey.current === key
    forceRefreshKey.current = null
    const request = (!refresh && requests.get(key)) || api.models({ app, providerId, refresh })
    requests.set(key, request)
    void request.then(
      (models) => {
        if (requests.get(key) === request) {
          requests.delete(key)
          modelSnapshots.delete(key)
          if (modelSnapshots.size >= 64) {
            modelSnapshots.delete(modelSnapshots.keys().next().value!)
          }
          modelSnapshots.set(key, { models, expires: Date.now() + 60_000 })
        }
        if (!disposed) {
          setState({ key, models, error: null, loading: false })
        }
      },
      (cause: unknown) => {
        if (requests.get(key) === request) {
          requests.delete(key)
        }
        if (!disposed) {
          setState({
            key,
            models: previous,
            error: (cause instanceof Error ? cause.message : String(cause)).replace(
              /^Error invoking remote method '[^']+': Error: /,
              ''
            ),
            loading: false
          })
        }
      }
    )
    return () => {
      disposed = true
    }
  }, [app, providerId, key, revision, enabled])
  return {
    ...(state?.key === key
      ? state
      : {
          models: cached ?? [],
          error: null,
          loading: Boolean(enabled && app && window.api?.ccSwitch?.models && providerId)
        }),
    refresh,
    reload
  }
}

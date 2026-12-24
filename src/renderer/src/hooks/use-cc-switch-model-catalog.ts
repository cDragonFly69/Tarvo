import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type {
  CcSwitchApp,
  CcSwitchModel,
  CcSwitchProvider
} from '../../../shared/cc-switch/cc-switch-types'
import {
  emptyOfficialModelCatalog,
  officialModelCatalogStore
} from './official-model-catalog-store'

import { scheduleAfterInputQuiet } from '@/lib/window-activity/input-quiet-scheduler'
import { providerModelCatalog } from './provider-model-catalog-store'

const emptyModels: CcSwitchModel[] = []
const empty = { models: emptyModels, error: null, loading: false }
const disabled = {
  snapshot: () => empty,
  subscribe: () => () => {},
  ensure: async (_refresh?: boolean) => {}
}

export function scheduleModelPrewarm(callback: () => void) {
  return scheduleAfterInputQuiet(callback, {
    delayMs: 300,
    quietMs: 150,
    idleTimeoutMs: 1000,
    maxWaitMs: 3000
  })
}

export function useCcSwitchModelCatalog(
  app: CcSwitchApp | undefined,
  provider: Pick<CcSwitchProvider, 'id' | 'catalogRevision' | 'catalogSnapshot'> | undefined,
  prewarm = false
) {
  const api = window.api?.ccSwitch
  const entry =
    app && api && provider?.id.startsWith('ccs-')
      ? providerModelCatalog(api, app, provider)
      : disabled
  const state = useSyncExternalStore(entry.subscribe, entry.snapshot, entry.snapshot)
  const refresh = useCallback(() => {
    void entry.ensure(true)
  }, [entry])
  const reload = useCallback(() => {
    void entry.ensure()
  }, [entry])
  useEffect(() => {
    if (entry === disabled) {
      return
    }
    if (prewarm) {
      return scheduleModelPrewarm(reload)
    }
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [entry, prewarm, reload])
  return { ...state, refresh, reload }
}

export function useOfficialModelCatalog(app: CcSwitchApp | undefined, brand?: string) {
  const api = window.api?.ccSwitch
  const store = app && api ? officialModelCatalogStore(api) : null
  const selectedBrand =
    brand ?? (app === 'claude' ? 'anthropic' : app === 'dsh' ? 'deepseek' : 'openai')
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

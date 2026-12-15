import {
  PROVIDER_CATALOG_TTL_MS,
  type CcSwitchApi,
  type CcSwitchApp,
  type CcSwitchModel,
  type CcSwitchProvider
} from '../../../shared/cc-switch/cc-switch-types'

const MAX_ENTRIES = 64
const RETRY_MS = 30_000

type State = { models: CcSwitchModel[]; loading: boolean; error: string | null }
type Source = Pick<CcSwitchProvider, 'id' | 'catalogRevision' | 'catalogSnapshot'>

function createEntry(api: Pick<CcSwitchApi, 'models'>, app: CcSwitchApp, source: Source) {
  const { id: providerId, catalogRevision, catalogSnapshot } = source
  const listeners = new Set<() => void>()
  let state: State = {
    models: catalogSnapshot?.models ?? [],
    loading: !catalogSnapshot,
    error: null
  }
  let nextCheckAt = catalogSnapshot ? catalogSnapshot.checkedAt + PROVIDER_CATALOG_TTL_MS : 0
  let pending: Promise<void> | undefined
  function publish(next: State) {
    if (
      state.models === next.models &&
      state.loading === next.loading &&
      state.error === next.error
    ) {
      return
    }
    state = next
    for (const notify of listeners) {
      notify()
    }
  }

  function ensure(refresh = false): Promise<void> {
    if (pending) {
      return pending
    }
    if (!refresh && nextCheckAt > Date.now()) {
      return Promise.resolve()
    }
    if (!state.models.length) {
      publish({ ...state, loading: true, error: null })
    }
    pending = api
      .models({ app, providerId, ...(catalogRevision ? { catalogRevision } : {}), refresh })
      .then((models) => {
        if (!models.length) {
          throw new Error('This provider returned an empty model catalog.')
        }
        nextCheckAt = Date.now() + PROVIDER_CATALOG_TTL_MS
        const unchanged = JSON.stringify(state.models) === JSON.stringify(models)
        publish({ models: unchanged ? state.models : models, loading: false, error: null })
      })
      .catch((cause: unknown) => {
        nextCheckAt = Date.now() + RETRY_MS
        const error = (cause instanceof Error ? cause.message : String(cause)).replace(
          /^Error invoking remote method '[^']+': Error: /,
          ''
        )
        publish({ ...state, error, loading: false })
      })
      .finally(() => {
        pending = undefined
      })
    return pending
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    ensure,
    inUse: () => Boolean(pending || listeners.size)
  }
}

export function createProviderModelCatalogStore(api: Pick<CcSwitchApi, 'models'>) {
  const entries = new Map<string, ReturnType<typeof createEntry>>()
  return (app: CcSwitchApp, provider: Source) => {
    const key = JSON.stringify([app, provider.id, provider.catalogRevision])
    const current = entries.get(key)
    if (current) {
      return current
    }
    for (const [id, entry] of entries) {
      if (entries.size < MAX_ENTRIES) {
        break
      }
      if (!entry.inUse()) {
        entries.delete(id)
      }
    }
    const entry = createEntry(api, app, provider)
    entries.set(key, entry)
    return entry
  }
}

const stores = new WeakMap<CcSwitchApi, ReturnType<typeof createProviderModelCatalogStore>>()

export function providerModelCatalog(api: CcSwitchApi, app: CcSwitchApp, provider: Source) {
  let store = stores.get(api)
  if (!store) {
    store = createProviderModelCatalogStore(api)
    stores.set(api, store)
  }
  return store(app, provider)
}

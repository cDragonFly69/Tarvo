import type {
  CcSwitchOfficialCatalog,
  CcSwitchOfficialModelCatalogRequest
} from '../../shared/cc-switch/cc-switch-types'
import { getMainHttpClient, type MainHttpClient } from '../network/http-client'
import {
  fetchOfficialCatalogRevision,
  OfficialCatalogError,
  publicCatalogSource,
  type OfficialCatalogRevision
} from './cc-switch-official-public-catalog'

const UPDATE_INTERVAL_MS = 24 * 60 * 60_000
const FAILURE_RETRY_INTERVAL_MS = 60 * 60_000

export type PersistedOfficialCatalog = OfficialCatalogRevision & {
  nextCheckAt: number
  error: CcSwitchOfficialCatalog['error']
}

export type OfficialCatalogPersistence = {
  read: (brand: string) => Promise<PersistedOfficialCatalog | null>
  write: (brand: string, catalog: PersistedOfficialCatalog) => Promise<void>
}

export function createCcSwitchOfficialPublicCatalog(deps: {
  persistence: OfficialCatalogPersistence
  http?: () => MainHttpClient
  now?: () => number
  reportError?: (error: unknown) => void
  initialCatalog?: (brand: string) => CcSwitchOfficialCatalog | undefined
}) {
  const now = deps.now ?? Date.now
  const reportError =
    deps.reportError ?? ((error) => console.warn('[official-model-catalog]', error))
  const entries = new Map<string, Promise<PersistedOfficialCatalog>>()
  const requests = new Map<string, Promise<CcSwitchOfficialCatalog>>()
  const read = (brand: string) => {
    let entry = entries.get(brand)
    if (!entry) {
      entry = deps.persistence
        .read(brand)
        .catch((error: unknown): PersistedOfficialCatalog => {
          reportError(error)
          return { models: [], documents: [], error: 'storage', nextCheckAt: 0 }
        })
        .then(async (saved): Promise<PersistedOfficialCatalog> => {
          const initial = deps.initialCatalog?.(brand)
          if (saved?.models.length || !initial?.models.length) {
            return saved ?? { models: [], documents: [], error: null, nextCheckAt: 0 }
          }
          const seeded = { ...initial, documents: [], error: saved?.error ?? null }
          try {
            await deps.persistence.write(brand, seeded)
            return seeded
          } catch (error) {
            reportError(error)
            return { ...seeded, error: 'storage' }
          }
        })
      entries.set(brand, entry)
    }
    return entry
  }
  const update = async (brand: string, previous: PersistedOfficialCatalog) => {
    let next: PersistedOfficialCatalog
    try {
      const revision = await fetchOfficialCatalogRevision(
        brand,
        (deps.http ?? getMainHttpClient)().fetch,
        previous,
        now()
      )
      next = { ...revision, error: null, nextCheckAt: now() + UPDATE_INTERVAL_MS }
    } catch (error) {
      reportError(error)
      next = {
        ...previous,
        error: error instanceof OfficialCatalogError ? error.code : 'network',
        nextCheckAt: now() + FAILURE_RETRY_INTERVAL_MS
      }
    }
    try {
      await deps.persistence.write(brand, next)
    } catch (error) {
      reportError(error)
      next = { ...next, error: 'storage' }
    }
    entries.set(brand, Promise.resolve(next))
    return { models: next.models, error: next.error, nextCheckAt: next.nextCheckAt }
  }
  return async (input: CcSwitchOfficialModelCatalogRequest): Promise<CcSwitchOfficialCatalog> => {
    const brand =
      input.brand ??
      (input.app === 'codex'
        ? 'openai'
        : input.app === 'antigravity'
          ? 'google'
          : input.app === 'dsh'
            ? 'deepseek'
            : 'anthropic')
    if (!publicCatalogSource(brand)) {
      return { models: [], error: 'unavailable', nextCheckAt: Number.MAX_SAFE_INTEGER }
    }
    const previous = await read(brand)
    if (input.cachedOnly || (!input.refresh && previous.nextCheckAt > now())) {
      return { models: previous.models, error: previous.error, nextCheckAt: previous.nextCheckAt }
    }
    let request = requests.get(brand)
    if (!request) {
      request = update(brand, previous).finally(() => requests.delete(brand))
      requests.set(brand, request)
    }
    return request
  }
}

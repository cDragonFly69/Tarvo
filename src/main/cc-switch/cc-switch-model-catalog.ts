import type {
  CcSwitchModel,
  CcSwitchModelCatalogRequest
} from '../../shared/cc-switch/cc-switch-types'
import { readFetchResponseJsonWithinLimit } from '../../shared/network/fetch-response-body'
import { getMainHttpClient, type MainHttpClient } from '../network/http-client'
import {
  readCcSwitchModelCatalogSourceOffMain,
  type CcSwitchModelCatalogSource
} from './cc-switch-route-worker-client'
import { parseCcSwitchModelCatalogPageViaRust } from '../rate-limits/rust-provider-protocol-client'

const MAX_MODELS = 2048
const MAX_CATALOG_BYTES = 2 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 15_000
const CACHE_DURATION_MS = 5 * 60_000
const MAX_CACHED_PROVIDERS = 32
const MAX_PAGES = 8

function isOfficialDeepSeekAnthropic(provider: CcSwitchModelCatalogSource): boolean {
  try {
    const base = new URL(provider.baseURL)
    return (
      provider.protocol === 'anthropic' &&
      base.protocol === 'https:' &&
      base.hostname === 'api.deepseek.com' &&
      (base.port === '' || base.port === '443') &&
      !base.username &&
      !base.password &&
      !base.search &&
      !base.hash &&
      base.pathname.replace(/\/$/, '') === '/anthropic'
    )
  } catch {
    return false
  }
}

async function fetchGeminiModelCatalog(
  provider: CcSwitchModelCatalogSource,
  send: MainHttpClient['fetch']
): Promise<CcSwitchModel[]> {
  const base = new URL(provider.baseURL)
  const version = /\/v1(?:alpha|beta)?\/?$/.test(base.pathname) ? '' : '/v1beta'
  const endpoint = `${provider.baseURL}${version}/models`
  const headers: Record<string, string> = {
    ...provider.customHeaders,
    'x-goog-api-key': provider.key
  }
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const models = new Map<string, CcSwitchModel>()
  const tokens = new Set<string>()
  let pageToken: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(endpoint)
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken)
    }
    let response: Response
    try {
      response = await send(url.href, { headers, signal, redirect: 'error' })
    } catch {
      throw new Error(
        'Could not reach this provider’s model catalog. Check the connection and retry.'
      )
    }
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 404) {
        throw new Error(
          'The model-list request returned HTTP 404. Chat requests use a separate endpoint, so this does not test sending a message.'
        )
      }
      throw new Error(`This provider’s model catalog returned HTTP ${response.status}.`)
    }
    let rawPayload: unknown
    try {
      rawPayload = await readFetchResponseJsonWithinLimit(response, MAX_CATALOG_BYTES)
    } catch {
      throw new Error('This provider returned an invalid or oversized model catalog.')
    }
    const parsedPage = await parseCcSwitchModelCatalogPageViaRust({
      protocol: 'gemini',
      payload: rawPayload
    })
    for (const entry of parsedPage.models) {
      if (
        [entry.id, entry.label].some(
          (value) =>
            value === provider.key || (provider.key.length >= 12 && value.includes(provider.key))
        )
      ) {
        throw new Error('This provider’s model catalog contains sensitive configuration data.')
      }
      models.set(entry.id, entry)
    }
    if (models.size > MAX_MODELS) {
      throw new Error('This provider’s model catalog exceeds the model limit.')
    }
    if (!parsedPage.nextCursor) {
      return [...models.values()]
    }
    if (tokens.has(parsedPage.nextCursor)) {
      throw new Error('This provider returned an invalid model catalog cursor.')
    }
    pageToken = parsedPage.nextCursor
    tokens.add(pageToken)
  }
  throw new Error('This provider’s model catalog exceeds the page limit.')
}

export async function fetchCcSwitchModelCatalog(
  provider: CcSwitchModelCatalogSource,
  send: MainHttpClient['fetch']
): Promise<CcSwitchModel[]> {
  if (provider.protocol === 'gemini') {
    return fetchGeminiModelCatalog(provider, send)
  }
  const base = new URL(provider.baseURL)
  const deepSeekAnthropic = isOfficialDeepSeekAnthropic(provider)
  const version = provider.protocol === 'anthropic' || base.pathname === '/' ? '/v1' : ''
  const endpoint = `${provider.baseURL}${version}/models`
  const endpoints = deepSeekAnthropic
    ? [endpoint, new URL('/v1/models', base.origin).href]
    : [endpoint]
  const headers: Record<string, string> = provider.bearer
    ? { Authorization: `Bearer ${provider.key}` }
    : { 'x-api-key': provider.key }
  if (provider.protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01'
  }
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  for (let endpointIndex = 0; endpointIndex < endpoints.length; endpointIndex++) {
    const models = new Map<string, CcSwitchModel>()
    const cursors = new Set<string>()
    let cursor: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = new URL(endpoints[endpointIndex]!)
      if (cursor) {
        url.searchParams.set('after_id', cursor)
      }
      let response: Response
      try {
        response = await send(url.href, { headers, signal, redirect: 'error' })
      } catch {
        throw new Error(
          'Could not reach this provider’s model catalog. Check the connection and retry.'
        )
      }
      if (!response.ok) {
        await response.body?.cancel()
        if (
          endpointIndex + 1 < endpoints.length &&
          page === 0 &&
          (response.status === 404 || response.status === 405)
        ) {
          break
        }
        if (response.status === 404) {
          throw new Error(
            'The model-list request returned HTTP 404. Chat requests use a separate endpoint, so this does not test sending a message.'
          )
        }
        throw new Error(`This provider’s model catalog returned HTTP ${response.status}.`)
      }
      let rawPayload: unknown
      try {
        rawPayload = await readFetchResponseJsonWithinLimit(response, MAX_CATALOG_BYTES)
      } catch {
        throw new Error('This provider returned an invalid or oversized model catalog.')
      }
      const parsedPage = await parseCcSwitchModelCatalogPageViaRust({
        protocol: provider.protocol,
        payload: rawPayload,
        officialDeepseekAnthropic: deepSeekAnthropic
      })
      for (const model of parsedPage.models) {
        if (
          [model.id, model.label, ...model.reasoningLevels].some(
            (value) =>
              value === provider.key || (provider.key.length >= 12 && value.includes(provider.key))
          )
        ) {
          throw new Error('This provider’s model catalog contains sensitive configuration data.')
        }
        models.set(model.id, model)
      }
      if (models.size > MAX_MODELS) {
        throw new Error('This provider’s model catalog exceeds the model limit.')
      }
      if (!parsedPage.hasMore) {
        return [...models.values()]
      }
      if (!parsedPage.nextCursor || cursors.has(parsedPage.nextCursor)) {
        throw new Error('This provider returned an invalid model catalog cursor.')
      }
      cursor = parsedPage.nextCursor
      cursors.add(cursor)
    }
    if (endpointIndex === endpoints.length - 1) {
      throw new Error('This provider’s model catalog exceeds the page limit.')
    }
  }
  throw new Error(
    'The model-list request returned HTTP 404. Chat requests use a separate endpoint, so this does not test sending a message.'
  )
}

/** Cache by the full host configuration revision; credentials never cross IPC. */
export function createCcSwitchModelCatalog(
  resolve = readCcSwitchModelCatalogSourceOffMain,
  http = getMainHttpClient
) {
  const cache = new Map<string, { expiresAt: number; result: Promise<CcSwitchModel[]> }>()
  return async (input: CcSwitchModelCatalogRequest): Promise<CcSwitchModel[]> => {
    const provider = await resolve({ app: input.app, providerId: input.providerId })
    const cached = cache.get(provider.identity)
    if (cached && !input.refresh && cached.expiresAt > Date.now()) {
      return cached.result
    }
    if (cache.size >= MAX_CACHED_PROVIDERS) {
      cache.delete(cache.keys().next().value!)
    }
    const client = http()
    const send =
      provider.protocol === 'anthropic' && client.fetchClaude ? client.fetchClaude : client.fetch
    const result = fetchCcSwitchModelCatalog(provider, send).catch((error: unknown) => {
      if (cache.get(provider.identity)?.result === result) {
        cache.delete(provider.identity)
      }
      throw error
    })
    cache.set(provider.identity, { expiresAt: Date.now() + CACHE_DURATION_MS, result })
    return result
  }
}

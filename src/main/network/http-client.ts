import type * as nodeHttp from 'node:http'
import type { Session } from 'electron'
import { buildConfiguredProxyEnv } from '../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import { nodeProxyFetch } from './node-proxy-fetch'

/** Desktop uses Chromium session/proxy state and user agent; headless hosts use Node/environment defaults.
 * Callers must consume or cancel response bodies: unread undici bodies can crash the process. */

export type MainHttpClient = {
  fetch(url: string, init?: RequestInit): Promise<Response>
  /** Per-request proxy-aware fetch for update traffic; Node hosts apply env/settings without touching globals. */
  fetchProxied?(url: string, init?: RequestInit): Promise<Response>
  fetchClaude?(url: string, init?: RequestInit): Promise<Response>
  resolveRoute?(url: string, source: 'app' | 'claude'): Promise<MainHttpRoute>
  proxySession(): Session | null
  partitionSession?(partition: string): Session
}

export type MainHttpRoute = {
  kind: 'direct' | 'proxy' | 'unresolved'
  endpoint?: string
}

function firstProxyValue(...values: readonly (string | undefined)[]): string | undefined {
  return values.find((value) => value?.trim())?.trim()
}

/** Normalizes HTTP(S)/ALL proxy env for Node's built-in proxy support, which ignores ALL_PROXY on its own. */
export function resolveNodeProxyEnvironment(
  env: NodeJS.ProcessEnv,
  settings = readNetworkProxySettings()
): nodeHttp.ProxyEnv {
  const configured = buildConfiguredProxyEnv(settings)
  const hasConfigured = Boolean(configured.HTTPS_PROXY || configured.HTTP_PROXY)
  const source = hasConfigured ? { ...env, ...configured } : env
  const allProxy = firstProxyValue(source.ALL_PROXY, source.all_proxy)
  const httpProxy = firstProxyValue(source.HTTP_PROXY, source.http_proxy) ?? allProxy
  const httpsProxy = firstProxyValue(source.HTTPS_PROXY, source.https_proxy) ?? allProxy
  const noProxy = firstProxyValue(source.NO_PROXY, source.no_proxy)
  const resolved: nodeHttp.ProxyEnv = {}
  if (httpProxy) {
    resolved.HTTP_PROXY = httpProxy
    resolved.http_proxy = httpProxy
  }
  if (httpsProxy) {
    resolved.HTTPS_PROXY = httpsProxy
    resolved.https_proxy = httpsProxy
  }
  if (noProxy !== undefined) {
    resolved.NO_PROXY = noProxy
    resolved.no_proxy = noProxy
  }
  return resolved
}

function nodeFetchProxied(url: string, init?: RequestInit): Promise<Response> {
  const proxyEnv = resolveNodeProxyEnvironment(process.env)
  if (!proxyEnv.HTTP_PROXY && !proxyEnv.HTTPS_PROXY) {
    return globalThis.fetch(url, init)
  }
  return nodeProxyFetch(url, init, proxyEnv)
}

const nodeHttpClient: MainHttpClient = {
  fetch: (url, init) => globalThis.fetch(url, init),
  fetchProxied: nodeFetchProxied,
  proxySession: () => null
}

let current: MainHttpClient = nodeHttpClient

export function setMainHttpClient(client: MainHttpClient | null): void {
  current = client ?? nodeHttpClient
}

export function getMainHttpClient(): MainHttpClient {
  return current
}

/** Uses the main client, preferring its per-request proxy path when one is provided. */
export function fetchMainHttpClientProxied(url: string, init?: RequestInit): Promise<Response> {
  const client = getMainHttpClient()
  return client.fetchProxied ? client.fetchProxied(url, init) : client.fetch(url, init)
}

export function requirePartitionSession(partition: string, providerLabel: string): Session {
  const client = getMainHttpClient()
  if (!client.partitionSession) {
    throw new Error(
      `${providerLabel} usage from a session cookie needs the Tavro desktop app and is not available on this server`
    )
  }
  return client.partitionSession(partition)
}

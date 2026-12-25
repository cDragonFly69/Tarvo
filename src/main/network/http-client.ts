import type * as nodeHttp from 'node:http'
import type { Session } from 'electron'
import {
  buildConfiguredProxyEnv,
  getProxyBypassRulesFromEnvironment,
  getProxyUrlFromEnvironment,
  MANAGED_PROXY_LOOPBACK,
  type NetworkProxySettings
} from '../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import { isManagedNetworkProtectionActive, protectedProxyEndpoint } from './managed/network-desktop'
import { proxyEndpointEnvironment } from './managed/proxy-environment'
import {
  readMacosSystemProxyEnvironment,
  type MacosSystemProxyEnvironment
} from './macos-system-proxy-environment'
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

function normalizeProxyEnvironment(env: NodeJS.ProcessEnv): nodeHttp.ProxyEnv {
  const allProxy = firstProxyValue(env.ALL_PROXY, env.all_proxy)
  const httpProxy = firstProxyValue(env.HTTP_PROXY, env.http_proxy) ?? allProxy
  const httpsProxy = firstProxyValue(env.HTTPS_PROXY, env.https_proxy) ?? allProxy
  const noProxy = firstProxyValue(env.NO_PROXY, env.no_proxy)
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

/** Normalizes HTTP(S)/ALL proxy env for Node's built-in proxy support, which ignores ALL_PROXY on its own. */
export function resolveNodeProxyEnvironment(
  env: NodeJS.ProcessEnv,
  settings: NetworkProxySettings | null = readNetworkProxySettings()
): nodeHttp.ProxyEnv {
  const configured = buildConfiguredProxyEnv(settings)
  const hasConfigured = Boolean(configured.HTTPS_PROXY || configured.HTTP_PROXY)
  const source = hasConfigured ? { ...env, ...configured } : env
  return normalizeProxyEnvironment(source)
}

const LOOPBACK_BYPASS_RULES = ['localhost', '127.0.0.1', '::1'] as const

function withLoopbackBypass(proxyEnv: nodeHttp.ProxyEnv): nodeHttp.ProxyEnv {
  if (!proxyEnv.HTTP_PROXY && !proxyEnv.HTTPS_PROXY) {
    return proxyEnv
  }
  const rules = (proxyEnv.NO_PROXY ?? '')
    .split(/[;,\n]/)
    .map((rule) => rule.trim())
    .filter(Boolean)
  for (const loopback of LOOPBACK_BYPASS_RULES) {
    if (!rules.includes(loopback)) {
      rules.push(loopback)
    }
  }
  const noProxy = rules.join(',')
  return { ...proxyEnv, NO_PROXY: noProxy, no_proxy: noProxy }
}

function mergeNoProxyRules(...values: readonly (string | undefined)[]): string | undefined {
  const rules: string[] = []
  for (const value of values) {
    for (const rule of (value ?? '').split(/[;,\n]/)) {
      const trimmed = rule.trim()
      if (trimmed && !rules.includes(trimmed)) {
        rules.push(trimmed)
      }
    }
  }
  return rules.length > 0 ? rules.join(',') : undefined
}

function isLoopbackHostname(hostname: string): boolean {
  const value = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return (
    value === 'localhost' ||
    value.endsWith('.localhost') ||
    value.startsWith('127.') ||
    value === '::1' ||
    value === '0:0:0:0:0:0:0:1'
  )
}

export type NodeProxyEnvironmentSource = {
  platform?: NodeJS.Platform
  settings?: NetworkProxySettings | null
  readSystemProxy?: () => Promise<MacosSystemProxyEnvironment>
  readLoginShellEnv?: () => Promise<NodeJS.ProcessEnv | null>
}

const LOGIN_SHELL_PROXY_CACHE_MS = 60_000
let cachedLoginShellEnvironment: { value: NodeJS.ProcessEnv | null; at: number } | null = null
let pendingLoginShellEnvironment: Promise<NodeJS.ProcessEnv | null> | null = null

async function readCachedLoginShellEnvironment(): Promise<NodeJS.ProcessEnv | null> {
  const now = Date.now()
  if (
    cachedLoginShellEnvironment &&
    now - cachedLoginShellEnvironment.at < LOGIN_SHELL_PROXY_CACHE_MS
  ) {
    return cachedLoginShellEnvironment.value
  }
  if (!pendingLoginShellEnvironment) {
    pendingLoginShellEnvironment = import('../startup/shell-environment/login-shell-environment.js')
      .then(({ resolveLoginShellEnvironment }) => resolveLoginShellEnvironment({ timeoutMs: 3000 }))
      .catch(() => null)
      .then((value) => {
        cachedLoginShellEnvironment = { value, at: Date.now() }
        pendingLoginShellEnvironment = null
        return value
      })
  }
  return pendingLoginShellEnvironment
}

async function readSystemProxyEnvironment(
  read: (() => Promise<MacosSystemProxyEnvironment>) | undefined
): Promise<MacosSystemProxyEnvironment> {
  try {
    return await (read ? read() : readMacosSystemProxyEnvironment())
  } catch {
    return { kind: 'unavailable', reason: 'read-failed' }
  }
}

/**
 * Resolves proxy settings for a Node-host update request: explicit settings/env first, then
 * macOS system proxy (GUI processes lack shell env), then the login shell environment.
 */
export async function resolveNodeProxyEnvironmentForUrl(
  url: string,
  env: NodeJS.ProcessEnv = process.env,
  options: NodeProxyEnvironmentSource = {}
): Promise<nodeHttp.ProxyEnv> {
  const settings = options.settings === undefined ? readNetworkProxySettings() : options.settings
  const explicit = resolveNodeProxyEnvironment(env, settings)
  if (explicit.HTTP_PROXY || explicit.HTTPS_PROXY) {
    return explicit
  }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return explicit
  }
  // Local update fixtures and loopback services must not be sent to a discovered proxy.
  if (isLoopbackHostname(parsed.hostname)) {
    return explicit
  }
  const platform = options.platform ?? process.platform
  if (platform === 'darwin') {
    const system = await readSystemProxyEnvironment(options.readSystemProxy)
    const systemEnv = system.kind === 'environment' ? system.env : null
    if (
      systemEnv &&
      (systemEnv.HTTP_PROXY || systemEnv.HTTPS_PROXY || systemEnv.ALL_PROXY || systemEnv.all_proxy)
    ) {
      const bypass =
        firstProxyValue(env.NO_PROXY, env.no_proxy) ??
        firstProxyValue(systemEnv.NO_PROXY, systemEnv.no_proxy)
      const merged: NodeJS.ProcessEnv = { ...env, ...systemEnv }
      if (bypass !== undefined) {
        merged.NO_PROXY = bypass
        merged.no_proxy = bypass
      }
      const discovered = resolveNodeProxyEnvironment(merged, null)
      if (discovered.HTTP_PROXY || discovered.HTTPS_PROXY) {
        return withLoopbackBypass(discovered)
      }
    }
  }
  if (platform !== 'win32') {
    let shellEnv: NodeJS.ProcessEnv | null = null
    try {
      shellEnv = await (options.readLoginShellEnv
        ? options.readLoginShellEnv()
        : readCachedLoginShellEnvironment())
    } catch {
      shellEnv = null
    }
    const shellProxy = shellEnv ? getProxyUrlFromEnvironment(shellEnv) : null
    if (shellEnv && shellProxy?.ok && shellProxy.value) {
      const discoveryEnv: NodeJS.ProcessEnv = {
        HTTP_PROXY: shellProxy.value,
        http_proxy: shellProxy.value,
        HTTPS_PROXY: shellProxy.value,
        https_proxy: shellProxy.value
      }
      const bypass = mergeNoProxyRules(
        env.NO_PROXY,
        env.no_proxy,
        getProxyBypassRulesFromEnvironment(shellEnv)
      )
      if (bypass !== undefined) {
        discoveryEnv.NO_PROXY = bypass
        discoveryEnv.no_proxy = bypass
      }
      const discovered = resolveNodeProxyEnvironment(discoveryEnv, null)
      if (discovered.HTTP_PROXY || discovered.HTTPS_PROXY) {
        return withLoopbackBypass(discovered)
      }
    }
  }
  return explicit
}

export type NodeProxyFetchOptions = NodeProxyEnvironmentSource & {
  env?: NodeJS.ProcessEnv
}

/** Proxy-aware fetch for Node-host update traffic using env, system proxy, or login shell discovery. */
export async function fetchNodeHttpClientProxied(
  url: string,
  init?: RequestInit,
  options: NodeProxyFetchOptions = {}
): Promise<Response> {
  let targetHost = ''
  try {
    targetHost = new URL(url).hostname
  } catch {
    targetHost = ''
  }
  if (isManagedNetworkProtectionActive() && (!targetHost || !isLoopbackHostname(targetHost))) {
    const protectedEndpoint = protectedProxyEndpoint('app')
    if (!protectedEndpoint) {
      throw new Error('已开启强制固定代理，当前代理通道不可用，已拦截直连以保护真实 IP。')
    }
    return nodeProxyFetch(
      url,
      init,
      proxyEndpointEnvironment(protectedEndpoint, MANAGED_PROXY_LOOPBACK)
    )
  }
  const proxyEnv = await resolveNodeProxyEnvironmentForUrl(url, options.env ?? process.env, options)
  if (!proxyEnv.HTTP_PROXY && !proxyEnv.HTTPS_PROXY) {
    return globalThis.fetch(url, init)
  }
  return nodeProxyFetch(url, init, proxyEnv)
}

function nodeFetchProxied(url: string, init?: RequestInit): Promise<Response> {
  return fetchNodeHttpClientProxied(url, init)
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

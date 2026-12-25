import {
  MANAGED_PROXY_LOOPBACK,
  PROXY_ENVIRONMENT_KEYS,
  PROXY_ENV_KEYS,
  sanitizeNoProxyRules
} from '../../../shared/network/network-proxy'

const proxyKeys = new Set(PROXY_ENVIRONMENT_KEYS.map((key) => key.toUpperCase()))
const proxyUrlKeys = new Set(PROXY_ENV_KEYS.map((key) => key.toUpperCase()))

export function isNetworkProxyEnvKey(key: string): boolean {
  return proxyKeys.has(key.toUpperCase())
}

export function hasProxyUrlEnvKey(env: Record<string, string | undefined> | undefined): boolean {
  if (!env) {
    return false
  }
  return Object.entries(env).some(
    ([key, value]) => proxyUrlKeys.has(key.toUpperCase()) && Boolean(value?.trim())
  )
}

export function proxyEndpointEnvironment(
  endpoint: string,
  noProxy = MANAGED_PROXY_LOOPBACK
): Record<string, string> {
  const sanitizedNoProxy = sanitizeNoProxyRules(noProxy, {
    separator: ',',
    includeLoopback: true
  })
  return {
    ...Object.fromEntries(PROXY_ENV_KEYS.map((key) => [key, endpoint])),
    NO_PROXY: sanitizedNoProxy,
    no_proxy: sanitizedNoProxy,
    NODE_USE_ENV_PROXY: '1'
  }
}

export function managedProxyEnvironment<T extends NodeJS.ProcessEnv>(
  parent: T,
  endpoint: string,
  noProxy = MANAGED_PROXY_LOOPBACK
): T {
  const env = { ...parent }
  for (const key of Object.keys(env)) {
    if (isNetworkProxyEnvKey(key)) {
      delete env[key]
    }
  }
  return Object.assign(env, proxyEndpointEnvironment(endpoint, noProxy))
}

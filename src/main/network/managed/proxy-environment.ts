import {
  MANAGED_PROXY_LOOPBACK,
  PROXY_ENVIRONMENT_KEYS,
  PROXY_ENV_KEYS
} from '../../../shared/network/network-proxy'

const proxyKeys = new Set(PROXY_ENVIRONMENT_KEYS.map((key) => key.toUpperCase()))

export function isNetworkProxyEnvKey(key: string): boolean {
  return proxyKeys.has(key.toUpperCase())
}

export function proxyEndpointEnvironment(endpoint: string): Record<string, string> {
  return {
    ...Object.fromEntries(PROXY_ENV_KEYS.map((key) => [key, endpoint])),
    NO_PROXY: MANAGED_PROXY_LOOPBACK,
    no_proxy: MANAGED_PROXY_LOOPBACK
  }
}

export function managedProxyEnvironment<T extends NodeJS.ProcessEnv>(
  parent: T,
  endpoint: string
): T {
  const env = { ...parent }
  for (const key of Object.keys(env)) {
    if (isNetworkProxyEnvKey(key)) {
      delete env[key]
    }
  }
  return Object.assign(env, proxyEndpointEnvironment(endpoint))
}

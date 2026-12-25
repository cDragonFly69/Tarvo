import {
  buildConfiguredProxyEnv,
  CAPTURE_PROXY_NO_PROXY,
  getProxyBypassRulesFromEnvironment,
  PROXY_ENV_KEYS,
  sanitizeNoProxyRules
} from '../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import { captureProxyEndpoint, protectedProxyEndpoint } from './managed/network-desktop'
import { managedProxyEnvironment, proxyEndpointEnvironment } from './managed/proxy-environment'

const GO_NET_HTTP_UNSUPPORTED_PROXY_PROTOCOLS = new Set(['socks:', 'socks4:'])
const PROXY_URL_KEYS = new Set(PROXY_ENV_KEYS.map((key) => key.toLowerCase()))
const CAPTURE_NO_PROXY = CAPTURE_PROXY_NO_PROXY

function protectedExecutorEndpoint(): string | undefined {
  try {
    return typeof protectedProxyEndpoint === 'function'
      ? protectedProxyEndpoint('executor')
      : undefined
  } catch {
    // Why: tests and partial environments may not provide the strict endpoint export.
    return undefined
  }
}

function captureExecutorEndpoint(): string | undefined {
  try {
    return typeof captureProxyEndpoint === 'function' ? captureProxyEndpoint('executor') : undefined
  } catch {
    return undefined
  }
}

export function gitProxyEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const endpoint = protectedExecutorEndpoint()
  if (endpoint) {
    return managedProxyEnvironment(env, endpoint)
  }
  return { ...env, ...buildConfiguredProxyEnv(readNetworkProxySettings()) }
}

// For Go-based CLIs such as glab: unlike buildConfiguredProxyEnv's shared policy, an inherited
// proxy env wins and NO_PROXY is unioned so no working setup regresses.
export function withConfiguredProxyEnv(
  env: NodeJS.ProcessEnv | undefined,
  settings = readNetworkProxySettings()
): NodeJS.ProcessEnv | undefined {
  const endpoint = protectedExecutorEndpoint()
  if (endpoint) {
    return managedProxyEnvironment(env ?? process.env, endpoint)
  }
  const baseEnv = env ?? process.env
  const hasInheritedProxy = Object.entries(baseEnv).some(
    ([key, value]) => PROXY_URL_KEYS.has(key.toLowerCase()) && Boolean(value?.trim())
  )
  if (hasInheritedProxy) {
    return env
  }
  const captureEndpoint = captureExecutorEndpoint()
  if (captureEndpoint) {
    return {
      ...baseEnv,
      ...proxyEndpointEnvironment(captureEndpoint, CAPTURE_NO_PROXY)
    }
  }
  const proxyEnv = buildConfiguredProxyEnv(settings)
  const proxyUrl = proxyEnv.HTTPS_PROXY
  if (!proxyUrl || GO_NET_HTTP_UNSUPPORTED_PROXY_PROTOCOLS.has(new URL(proxyUrl).protocol)) {
    return env
  }
  const bypassRules = [
    ...getProxyBypassRulesFromEnvironment(baseEnv).split(';'),
    ...proxyEnv.NO_PROXY.split(',')
  ].filter(Boolean)
  const noProxy = sanitizeNoProxyRules(bypassRules.join(','), { separator: ',' })
  return { ...baseEnv, ...proxyEnv, NO_PROXY: noProxy, no_proxy: noProxy }
}

import {
  CAPTURE_PROXY_NO_PROXY,
  MANAGED_PROXY_LOOPBACK
} from '../../../shared/network/network-proxy'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import { captureChannelForAgent, type CaptureChannelKey } from './capture-channels'
import {
  captureProxyEndpoint,
  getManagedNetworkIfConfigured,
  protectedProxyEndpoint
} from './network-desktop'
import {
  hasProxyUrlEnvKey,
  isNetworkProxyEnvKey,
  managedProxyEnvironment,
  proxyEndpointEnvironment
} from './proxy-environment'

export function captureProxyEnvironmentForChannel<T extends NodeJS.ProcessEnv>(
  parent: T,
  channel: CaptureChannelKey
): T | undefined {
  const endpoint = captureProxyEndpoint(channel)
  return endpoint ? managedProxyEnvironment(parent, endpoint, CAPTURE_PROXY_NO_PROXY) : undefined
}

export function captureProxyEndpointForAgent(
  agent: string | undefined,
  command?: string,
  args?: readonly string[]
): string | undefined {
  return captureProxyEndpoint(captureChannelForAgent(agent, command, args))
}

function usesTavroManagedEndpoint(env: Record<string, string> | undefined): boolean {
  if (!env) {
    return false
  }
  const network = getManagedNetworkIfConfigured()
  if (!network) {
    return false
  }
  const url = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy
  return Boolean(url && network.ownsEndpoint(url))
}

function safeProtectedExecutorEndpoint(): string | undefined {
  try {
    return typeof protectedProxyEndpoint === 'function'
      ? protectedProxyEndpoint('executor')
      : undefined
  } catch {
    return undefined
  }
}

/** Overlay protected or capture proxy variables after inherited env while keeping unrelated deletions. */
export function applyCaptureProxyToLaunch<T extends ProviderProcessLaunch>(
  launch: T,
  channel: CaptureChannelKey,
  inheritedEnv: NodeJS.ProcessEnv
): T {
  const strictEndpoint = safeProtectedExecutorEndpoint()
  if (strictEndpoint) {
    if (usesTavroManagedEndpoint(launch.env)) {
      return launch
    }
    const proxyEnv = proxyEndpointEnvironment(strictEndpoint, MANAGED_PROXY_LOOPBACK)
    const addedKeys = new Set(Object.keys(proxyEnv))
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(launch.env ?? {})) {
      if (!isNetworkProxyEnvKey(key)) {
        env[key] = value
      }
    }
    Object.assign(env, proxyEnv)
    const envToDelete = [
      ...new Set([
        ...(launch.envToDelete ?? []).filter(
          (key) => !(isNetworkProxyEnvKey(key) && addedKeys.has(key))
        ),
        ...Object.keys(inheritedEnv).filter(
          (key) => isNetworkProxyEnvKey(key) && !addedKeys.has(key)
        )
      ])
    ]
    return { ...launch, env, envToDelete }
  }
  if (hasProxyUrlEnvKey(launch.env)) {
    return launch
  }
  const endpoint = captureProxyEndpoint(channel)
  if (!endpoint) {
    return launch
  }
  const proxyEnv = proxyEndpointEnvironment(endpoint, CAPTURE_PROXY_NO_PROXY)
  const addedKeys = new Set(Object.keys(proxyEnv))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(launch.env ?? {})) {
    if (!isNetworkProxyEnvKey(key)) {
      env[key] = value
    }
  }
  Object.assign(env, proxyEnv)
  const envToDelete = [
    ...new Set([
      ...(launch.envToDelete ?? []).filter(
        (key) => !(isNetworkProxyEnvKey(key) && addedKeys.has(key))
      ),
      ...Object.keys(inheritedEnv).filter((key) => isNetworkProxyEnvKey(key) && !addedKeys.has(key))
    ])
  ]
  return { ...launch, env, envToDelete }
}

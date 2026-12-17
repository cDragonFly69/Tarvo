// Network layer for in-app CLI downloads: configured proxy first, otherwise system/default network.

import type { NetworkProxySettings } from '../../shared/network/network-proxy'
import {
  redactProxyCliInstallUrl,
  resolveCliInstallProxyUrl,
  type ProxyCliInstallUrlFailureCode
} from '../../shared/network/proxy-cli-install'
import {
  fetchNodeHttpClientProxied,
  resolveNodeProxyEnvironment,
  type NodeProxyEnvironmentSource
} from '../network/http-client'
import { nodeProxyFetch } from '../network/node-proxy-fetch'

export type ProxyCliInstallFetch = (url: string, init?: RequestInit) => Promise<Response>

export type ProxyCliInstallNetwork = {
  fetch: ProxyCliInstallFetch
  viaProxy: boolean
  proxyUrl: string | null
  proxyLabel: string | null
}

export type ProxyCliInstallNetworkResult =
  | { ok: true; network: ProxyCliInstallNetwork }
  | { ok: false; code: ProxyCliInstallUrlFailureCode; message: string }

export type ProxyCliInstallNetworkOptions = {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  readSystemProxy?: NodeProxyEnvironmentSource['readSystemProxy']
  readLoginShellEnv?: NodeProxyEnvironmentSource['readLoginShellEnv']
  nodeFetch?: typeof nodeProxyFetch
  defaultFetch?: ProxyCliInstallFetch
}

export function createProxyCliInstallNetwork(
  settings: NetworkProxySettings | null | undefined,
  options: ProxyCliInstallNetworkOptions = {}
): ProxyCliInstallNetworkResult {
  const validated = resolveCliInstallProxyUrl(settings)
  if (!validated.ok) {
    return { ok: false, code: validated.code, message: validated.message }
  }
  const env = options.env ?? process.env
  if (validated.value) {
    const proxySettings: NetworkProxySettings = {
      ...settings,
      httpProxyUrl: validated.value,
      httpProxyBypassRules: settings?.httpProxyBypassRules ?? ''
    }
    const proxyEnv = resolveNodeProxyEnvironment(env, proxySettings)
    const fetchThroughProxy = options.nodeFetch ?? nodeProxyFetch
    return {
      ok: true,
      network: {
        fetch: (url, init) => fetchThroughProxy(url, init, proxyEnv),
        viaProxy: true,
        proxyUrl: validated.value,
        proxyLabel: redactProxyCliInstallUrl(validated.value)
      }
    }
  }
  const defaultFetch =
    options.defaultFetch ??
    ((url, init) =>
      fetchNodeHttpClientProxied(url, init, {
        env,
        settings: settings ?? { httpProxyUrl: '', httpProxyBypassRules: '' },
        ...(options.platform ? { platform: options.platform } : {}),
        ...(options.readSystemProxy ? { readSystemProxy: options.readSystemProxy } : {}),
        ...(options.readLoginShellEnv ? { readLoginShellEnv: options.readLoginShellEnv } : {})
      }))
  return {
    ok: true,
    network: {
      fetch: (url, init) => defaultFetch(url, init),
      viaProxy: false,
      proxyUrl: null,
      proxyLabel: null
    }
  }
}

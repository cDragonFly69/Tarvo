import { session, type Session } from 'electron'
import type { MainHttpClient, MainHttpRoute } from '../network/http-client'
import { hasElectronProxyCredentialsForSession } from '../network/electron-proxy-credentials'
import {
  applyProxySettingsToSession,
  awaitProxySessionApplication
} from '../network/proxy-settings'
import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import { fetchWithSessionProxyLogin } from './electron-proxy-login-fetch'
import {
  getManagedNetwork,
  getManagedNetworkIfConfigured,
  isManagedNetworkProtectionActive,
  managedClaudeProxy
} from '../network/managed/network-desktop'
import { installElectronProxyRequestGuard } from '../network/electron-proxy-request-guard'
import { parseSessionProxyRoute } from '../network/managed/network-request-observer'
import { findSessionProxyApplicationState } from '../network/proxy-session-application-state'

let claudeSession: { endpoint: string; ready: Promise<unknown>; session: Session } | undefined

async function fetchFromDefaultSession(url: string, init?: RequestInit): Promise<Response> {
  return fetchWithSessionProxyLogin(url, init, session.defaultSession)
}

async function fetchFromClaudeSession(url: string, init?: RequestInit): Promise<Response> {
  const proxy = managedClaudeProxy()
  if (!proxy) {
    return fetchFromDefaultSession(url, init)
  }
  if (claudeSession?.endpoint !== proxy.endpoint) {
    const partition = session.fromPartition('tavro-managed-claude', { cache: false })
    installElectronProxyRequestGuard(partition, 'claude')
    claudeSession = {
      endpoint: proxy.endpoint,
      session: partition,
      ready: applyProxySettingsToSession(partition, {
        httpProxyUrl: proxy.endpoint,
        httpProxyBypassRules: '<-loopback>'
      })
    }
  }
  const selected = claudeSession
  try {
    await waitForPromiseWithSignal(selected.ready, init?.signal ?? undefined)
  } catch (error) {
    if (claudeSession === selected) {
      claudeSession = undefined
    }
    throw error
  }
  if (hasElectronProxyCredentialsForSession(selected.session)) {
    return fetchWithSessionProxyLogin(url, init, selected.session)
  }
  return selected.session.fetch(url, init)
}

async function resolveHttpRoute(url: string, source: 'app' | 'claude'): Promise<MainHttpRoute> {
  const effectiveSource = source === 'claude' && managedClaudeProxy() ? 'claude' : 'app'
  const managed = effectiveSource === 'claude' || isManagedNetworkProtectionActive()
  if (managed) {
    const endpoint = getManagedNetwork().proxyFor(effectiveSource, new URL(url).hostname)
    return endpoint ? { kind: 'proxy', endpoint } : { kind: 'direct' }
  }
  const current = session.defaultSession
  if (!(await awaitProxySessionApplication(current))) {
    throw new Error('The proxy policy could not be applied.')
  }
  const revision = findSessionProxyApplicationState(current)?.tail
  const route = parseSessionProxyRoute(await current.resolveProxy(url))
  if (findSessionProxyApplicationState(current)?.tail !== revision) {
    throw new Error('The proxy policy changed during detection.')
  }
  if (route.route === 'proxy' && route.proxyEndpoint) {
    const capture = getManagedNetworkIfConfigured()
    if (capture?.ownsEndpoint(route.proxyEndpoint)) {
      return capture.resolveRouteForSource(effectiveSource, url)
    }
  }
  return route.route === 'proxy'
    ? { kind: 'proxy', endpoint: route.proxyEndpoint }
    : { kind: route.route === 'direct' ? 'direct' : 'unresolved' }
}

/** Chromium honors session/proxy state; read defaultSession per call because it throws before app readiness. */
export const electronHttpClient: MainHttpClient = {
  fetch: fetchFromDefaultSession,
  // Chromium resolves macOS system/PAC/SOCKS and configured session proxies; never fall back to Node env.
  fetchProxied: fetchFromDefaultSession,
  fetchClaude: fetchFromClaudeSession,
  resolveRoute: resolveHttpRoute,
  proxySession: () => session.defaultSession,
  partitionSession: (partition) => session.fromPartition(partition)
}

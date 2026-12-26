import type { NetworkProxySettings } from '../../shared/network/network-proxy'
import { clearElectronProxyCredentialsForSession } from './electron-proxy-credentials'
import { runBoundedProxyApplication } from './bounded-proxy-application'
import { notifyProxySessionReadinessChanged } from './proxy-session-readiness-listeners'
import { defaultProxySession, type ProxySession } from './electron-default-proxy-session'
import { resolveProxyPolicyWithoutSession, type ProxyApplyResult } from './proxy-policy-resolution'
import { isManagedNetworkProtectionActive } from './managed/network-desktop'
import { invalidateSystemDnsCache } from './managed/claude-leak-health'
import { readNetworkProxySettings } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import {
  applySessionProxyResult,
  proxyMemoKey,
  releaseSessionProxyPin,
  resolveAndApplySessionProxy,
  type SessionProxyApplicationOptions as ProxyApplicationOptions
} from './proxy-session-application'
import {
  findSessionProxyApplicationState,
  getSessionProxyApplicationState,
  type SessionProxyApplicationState
} from './proxy-session-application-state'

export function clearProxySessionCredentials(proxySession: ProxySession): void {
  const state = findSessionProxyApplicationState(proxySession)
  if (state) {
    state.credentials = null
  }
  clearElectronProxyCredentialsForSession(proxySession)
}

/** Wait for the newest policy; apply errors keep requests fail-closed. */
export async function awaitProxySessionApplication(proxySession: ProxySession): Promise<boolean> {
  while (true) {
    const state = findSessionProxyApplicationState(proxySession)
    if (!state || state.retired) {
      return !state
    }
    const observed = state.tail
    try {
      await observed
    } catch {
      if (state.tail === observed) {
        return false
      }
      continue
    }
    if (state.tail === observed) {
      return !state.retired
    }
  }
}

/** Readiness without waiting: true only once the newest policy applied (or none is tracked). */
export function isProxySessionApplicationReady(proxySession: ProxySession): boolean {
  const state = findSessionProxyApplicationState(proxySession)
  return !state || (!state.retired && state.readiness === 'ready')
}

export function getProxySessionApplicationReadiness(
  proxySession: ProxySession
): boolean | Promise<boolean> {
  const state = findSessionProxyApplicationState(proxySession)
  if (!state) {
    return true
  }
  if (state.retired || state.readiness === 'failed') {
    return false
  }
  if (state.readiness === 'ready') {
    return true
  }
  return awaitProxySessionApplication(proxySession)
}

export async function releaseProxySessionApplication(
  proxySession: ProxySession,
  allowRetired = false
): Promise<void> {
  await enqueueSessionProxyApplication(
    proxySession,
    async (state) => {
      await releaseSessionProxyPin(proxySession, state)
      clearElectronProxyCredentialsForSession(proxySession)
      return { source: 'none' }
    },
    allowRetired
  )
}

export async function retireProxySessionApplication(proxySession: ProxySession): Promise<void> {
  const state = getSessionProxyApplicationState(proxySession)
  state.retired = true
  notifyProxySessionReadinessChanged(proxySession)
  try {
    await releaseProxySessionApplication(proxySession, true)
  } finally {
    clearProxySessionCredentials(proxySession)
  }
}

async function enqueueSessionProxyApplication(
  proxySession: ProxySession,
  apply: (state: SessionProxyApplicationState) => Promise<ProxyApplyResult>,
  allowRetired = false
): Promise<ProxyApplyResult> {
  const state = getSessionProxyApplicationState(proxySession)
  if (state.retired && !allowRetired) {
    throw new Error('Proxy session is retired')
  }
  const operation = state.tail
    .catch(() => {})
    .then(() => runBoundedProxyApplication(() => apply(state)))
  state.tail = operation
  state.readiness = 'pending'
  notifyProxySessionReadinessChanged(proxySession)
  const settle = (readiness: 'ready' | 'failed') => (): void => {
    if (state.tail === operation) {
      state.readiness = readiness
      notifyProxySessionReadinessChanged(proxySession)
    }
  }
  void operation.then(settle('ready'), settle('failed'))
  return operation
}

export function applyProxySettingsToSession(
  proxySession: ProxySession,
  settings: NetworkProxySettings,
  options: ProxyApplicationOptions = {}
): Promise<ProxyApplyResult> {
  return enqueueSessionProxyApplication(proxySession, (state) =>
    resolveAndApplySessionProxy(proxySession, state, settings, options)
  )
}

export async function ensureElectronProxyFromEnvironment(
  options: {
    proxySession?: ProxySession
    env?: Record<string, string | undefined>
    force?: boolean
    probeUrl?: string
  } = {}
): Promise<ProxyApplyResult> {
  const managed = isManagedNetworkProtectionActive()
  const configuredSettings = readNetworkProxySettings()
  const settings = configuredSettings ?? {}
  const defaultSession = !options.proxySession || managed ? defaultProxySession() : null
  const proxySession = options.proxySession ?? defaultSession
  if (!proxySession) {
    return resolveProxyPolicyWithoutSession(settings, options.env ?? process.env)
  }
  const effectiveOptions =
    configuredSettings && proxySession === defaultSession
      ? { ...options, managedSource: 'app' as const }
      : options
  return enqueueSessionProxyApplication(proxySession, (state) => {
    if (proxySession === defaultSession && managed) {
      return resolveAndApplySessionProxy(proxySession, state, settings, {
        ...options,
        managedSource: 'app'
      })
    }
    if (!options.force && state.appliedResult !== null) {
      if (state.settledKey === proxyMemoKey(state.appliedResult)) {
        return Promise.resolve(state.appliedResult)
      }
      return applySessionProxyResult(proxySession, state, state.appliedResult, state.credentials)
    }
    return resolveAndApplySessionProxy(proxySession, state, settings, effectiveOptions)
  })
}

export function applyElectronProxySettings(
  settings: NetworkProxySettings,
  options: {
    proxySession?: ProxySession
    env?: Record<string, string | undefined>
    probeUrl?: string
  } = {}
): Promise<ProxyApplyResult> {
  invalidateSystemDnsCache()
  const proxySession = options.proxySession ?? defaultProxySession()
  if (!proxySession) {
    return Promise.resolve(resolveProxyPolicyWithoutSession(settings, options.env ?? process.env))
  }
  return applyProxySettingsToSession(proxySession, settings, {
    env: options.env,
    probeUrl: options.probeUrl,
    managedSource: 'app'
  })
}

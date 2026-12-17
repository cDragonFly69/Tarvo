import { useEffect, useSyncExternalStore } from 'react'
import {
  isProxyCliInstallAgent,
  isProxyCliInstallSnapshot,
  type ProxyCliInstallAgent,
  type ProxyCliInstallApi,
  type ProxyCliInstallSnapshot
} from '../../../../shared/network/proxy-cli-install'

export type ProxyCliInstallStoreState = {
  snapshot: ProxyCliInstallSnapshot
  apiAvailable: boolean
  loaded: boolean
}

const EMPTY_SNAPSHOT: ProxyCliInstallSnapshot = { revision: 0, entries: [] }

export const PROXY_CLI_INSTALL_INITIAL_STATE: ProxyCliInstallStoreState = {
  snapshot: EMPTY_SNAPSHOT,
  apiAvailable: false,
  loaded: false
}

let state: ProxyCliInstallStoreState = PROXY_CLI_INSTALL_INITIAL_STATE
let initialized = false
let unsubscribeFromApi: (() => void) | null = null
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) {
    listener()
  }
}

function setState(next: Partial<ProxyCliInstallStoreState>): void {
  state = { ...state, ...next }
  notify()
}

function api(): ProxyCliInstallApi | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }
  const candidate = window.api?.proxyCliInstall
  return candidate && typeof candidate === 'object' ? candidate : undefined
}

export function applyProxyCliInstallSnapshot(snapshot: ProxyCliInstallSnapshot): void {
  if (!isProxyCliInstallSnapshot(snapshot)) {
    return
  }
  setState({ snapshot, apiAvailable: true, loaded: true })
}

export function subscribeProxyCliInstall(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getProxyCliInstallState(): ProxyCliInstallStoreState {
  return state
}

export function initializeProxyCliInstall(): void {
  if (initialized) {
    return
  }
  initialized = true
  const apiClient = api()
  if (!apiClient) {
    setState({ loaded: true })
    return
  }
  setState({ apiAvailable: true })
  try {
    const maybeUnsubscribe = apiClient.onSnapshotChanged((snapshot) => {
      applyProxyCliInstallSnapshot(snapshot)
    })
    unsubscribeFromApi = typeof maybeUnsubscribe === 'function' ? maybeUnsubscribe : null
  } catch {
    unsubscribeFromApi = null
  }
  void apiClient.getSnapshot().then(
    (snapshot) => {
      if (isProxyCliInstallSnapshot(snapshot)) {
        applyProxyCliInstallSnapshot(snapshot)
      } else {
        setState({ loaded: true })
      }
    },
    () => setState({ loaded: true })
  )
}

export async function refreshProxyCliInstall(): Promise<void> {
  initializeProxyCliInstall()
  const apiClient = api()
  if (!apiClient) {
    return
  }
  const snapshot = await apiClient.getSnapshot().catch(() => null)
  if (isProxyCliInstallSnapshot(snapshot)) {
    applyProxyCliInstallSnapshot(snapshot)
  }
}

export async function installProxyCli(agent: ProxyCliInstallAgent): Promise<void> {
  initializeProxyCliInstall()
  const apiClient = api()
  if (!apiClient || !isProxyCliInstallAgent(agent)) {
    return
  }
  const snapshot = await apiClient.install(agent).catch(() => null)
  if (isProxyCliInstallSnapshot(snapshot)) {
    applyProxyCliInstallSnapshot(snapshot)
  } else {
    await refreshProxyCliInstall()
  }
}

export async function cancelProxyCli(agent: ProxyCliInstallAgent): Promise<void> {
  const apiClient = api()
  if (!apiClient) {
    return
  }
  const snapshot = await apiClient.cancel(agent).catch(() => null)
  if (isProxyCliInstallSnapshot(snapshot)) {
    applyProxyCliInstallSnapshot(snapshot)
  }
}

/** Seeds a snapshot for component tests and fixtures without an Electron preload. */
export function setProxyCliInstallSnapshotForPreview(snapshot: ProxyCliInstallSnapshot): void {
  state = { snapshot, apiAvailable: true, loaded: true }
  notify()
}

export function resetProxyCliInstallStoreForTesting(): void {
  unsubscribeFromApi?.()
  unsubscribeFromApi = null
  initialized = false
  state = PROXY_CLI_INSTALL_INITIAL_STATE
  notify()
}

export function useProxyCliInstallState(): ProxyCliInstallStoreState {
  const current = useSyncExternalStore(
    subscribeProxyCliInstall,
    getProxyCliInstallState,
    getProxyCliInstallState
  )
  useEffect(() => {
    initializeProxyCliInstall()
  }, [])
  return current
}

function getProxyCliInstallApiAvailable(): boolean {
  return state.apiAvailable
}

export function useProxyCliInstallApiAvailable(): boolean {
  const available = useSyncExternalStore(
    subscribeProxyCliInstall,
    getProxyCliInstallApiAvailable,
    getProxyCliInstallApiAvailable
  )
  useEffect(() => {
    initializeProxyCliInstall()
  }, [])
  return available
}

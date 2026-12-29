import type { NetworkMonitor } from './network-monitor'
import type { NetworkSettingsStore } from './network-settings-store'
import type { ManagedConnection } from './network-forwarding'
import type { CaptureEndpointDirectory } from './capture-endpoint-directory'
import { CAPTURE_CHANNELS, type CaptureChannel } from './capture-channels'
import {
  closeManagedProxyServers,
  openManagedProxyListeners,
  withAccountListener,
  type ListenerOptions
} from './network-listeners'
import { withShieldLaunch, type ShieldRequest } from '../../security/shield/shield-launch'
import {
  connectServiceConnection,
  resolveServiceConnectionRoute,
  type NetworkServiceConnectionsDeps
} from './network-service-connections'
import type {
  ManagedNetworkStatus,
  ManagedNetworkSettings
} from '../../../shared/network/managed-network'
import { saveManagedNetworkSettings } from './managed-network-settings-save'
import {
  installNetworkLifecycleGuard,
  type InstallNetworkLifecycleGuardOptions
} from './network-lifecycle-guard'

import { detectSystemHttpProxy } from './system-proxy-probe'
import type { ClaudeProxyGuardState } from '../../../shared/network/managed-network'
import type { ManagedNetworkRouting } from './managed-network-routing'
import type { ClaudeProxyStallGuard } from './claude-proxy-stall-guard'

export type SystemPowerGuardController = {
  dispose: () => void
}

/** Injectable suspend/resume lifecycle controller for Electron powerMonitor or test doubles. */
export function createSystemPowerGuardController(
  options: InstallNetworkLifecycleGuardOptions
): SystemPowerGuardController {
  const dispose = installNetworkLifecycleGuard(options)
  return { dispose }
}

function normalizeStrictProxySystemUrl(rawUrl: string): string {
  if (!rawUrl) {
    return rawUrl
  }
  try {
    const parsed = new URL(rawUrl)
    if (parsed.hostname.toLowerCase() === 'localhost') {
      parsed.hostname = '127.0.0.1'
      return `${parsed.protocol}//${parsed.host}`
    }
    return rawUrl
  } catch {
    return rawUrl
  }
}

export async function switchManagedClaudeProxyToSystem(input: {
  suggestedUrl?: string
  settings: NetworkSettingsStore
  routing: ManagedNetworkRouting
  claudeStallGuard: ClaudeProxyStallGuard
  saveSettings: (raw: unknown) => Promise<ManagedNetworkStatus>
}): Promise<ClaudeProxyGuardState> {
  const current = input.settings.snapshot()
  const rawSystemUrl =
    input.suggestedUrl?.trim() ||
    input.claudeStallGuard.snapshot().suggestedSystemProxyUrl ||
    (await detectSystemHttpProxy().catch(() => null)) ||
    ''
  const targetSystemUrl = current.settings.strictProxy
    ? normalizeStrictProxySystemUrl(rawSystemUrl)
    : rawSystemUrl
  if (targetSystemUrl) {
    input.routing.seedAutoClaudeProxy(targetSystemUrl)
  }
  const nextSettings: ManagedNetworkSettings = {
    ...current.settings,
    ...(current.settings.strictProxy && targetSystemUrl ? { proxyUrl: targetSystemUrl } : {}),
    claudeProxy: { mode: 'auto', url: '' }
  }
  await input.saveSettings({ revision: current.revision, settings: nextSettings })
  await input.routing.refreshAutoClaudeProxy().catch(() => undefined)
  input.claudeStallGuard.onProxyConfigChanged()
  return input.claudeStallGuard.checkRecoveryNow(true)
}

export function saveManagedNetworkServiceSettings(input: {
  raw: unknown
  settings: NetworkSettingsStore
  previous: ManagedNetworkSettings
  protectionActive: boolean
  endpoints: Iterable<string>
  start: () => Promise<void>
  activeConnections: () => Iterable<ManagedConnection>
  finish: (connection: ManagedConnection, error?: unknown) => void
  applyActiveSettings: (settings: ManagedNetworkSettings) => void
  snapshot: () => ManagedNetworkStatus
}): Promise<ManagedNetworkStatus> {
  return saveManagedNetworkSettings({
    raw: input.raw,
    store: input.settings,
    previous: input.previous,
    protectionActive: input.protectionActive,
    endpoints: input.endpoints,
    start: input.start,
    activeConnections: input.activeConnections,
    finish: input.finish,
    applyActiveSettings: input.applyActiveSettings,
    snapshot: input.snapshot
  })
}

export async function openNetworkServiceListeners(input: {
  directory: CaptureEndpointDirectory
  listenerOptions: ListenerOptions
  onReady: () => void
}): Promise<void> {
  input.directory.auth.reset(CAPTURE_CHANNELS.map((channel: CaptureChannel) => channel.key))
  await openManagedProxyListeners({ ...input.listenerOptions, auth: input.directory.auth })
  input.onReady()
}

export async function closeNetworkServiceListeners(input: {
  directory: CaptureEndpointDirectory
  listenerOptions: ListenerOptions
  capture: { close: () => void }
  active: Map<string, ManagedConnection>
  monitor: NetworkMonitor
  sockets: Set<NodeJS.ReadWriteStream & { destroy: () => void }>
}): Promise<void> {
  input.capture.close()
  for (const connection of input.active.values()) {
    connection.countBytes?.()
    input.monitor.finish(connection.entry)
    connection.abort.abort()
  }
  for (const socket of input.sockets) {
    socket.destroy()
  }
  await closeManagedProxyServers(input.listenerOptions.listeners.values())
  input.listenerOptions.listeners.clear()
  input.directory.clear()
}

export async function openNetworkService(input: {
  directory: CaptureEndpointDirectory
  listenerOptions: ListenerOptions
  onReady: () => void
  isAutoClaude: boolean
  refreshAutoClaudeProxy: () => Promise<unknown>
  onOpenFailed: () => Promise<void>
}): Promise<void> {
  try {
    await openNetworkServiceListeners({
      directory: input.directory,
      listenerOptions: input.listenerOptions,
      onReady: input.onReady
    })
    if (input.isAutoClaude) {
      void input.refreshAutoClaudeProxy()
    }
  } catch (error) {
    await input.onOpenFailed()
    throw error
  }
}

export function runShieldSessionWithListener<T>(input: {
  request: ShieldRequest
  start: () => Promise<void>
  listenerOptions: ListenerOptions
  connectionsDeps: NetworkServiceConnectionsDeps
  run: () => Promise<T>
}): Promise<T> {
  return withShieldLaunch(
    input.request,
    async (upstream, onStarted) => {
      await input.start()
      return withAccountListener(
        input.listenerOptions,
        (c) => connectServiceConnection(input.connectionsDeps, c, upstream),
        onStarted,
        (c) => resolveServiceConnectionRoute(input.connectionsDeps, c, upstream)
      )
    },
    input.run
  )
}

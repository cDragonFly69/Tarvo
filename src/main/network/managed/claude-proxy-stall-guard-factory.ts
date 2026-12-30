import type { Duplex } from 'node:stream'
import type {
  ClaudeProxyGuardState,
  ManagedNetworkSettings
} from '../../../shared/network/managed-network'
import type { CaptureChannel } from './capture-channels'
import type { CaptureEndpointDirectory } from './capture-endpoint-directory'
import { blockedContextFromConnection } from './claude-proxy-blocked-log'
import { ClaudeEgressGuard, probeClaudeEgressWithDeps } from './claude-egress-guard'
import { createDefaultSuggestedSystemProxyDetector } from './claude-proxy-guard-helpers'
import {
  ClaudeProxyStallGuard,
  isClaudeProxyProtectionEnabled,
  isProtectedClaudeHost,
  probeProxyProtocolResponsive,
  type ClaudeProxyStallGuardOptions
} from './claude-proxy-stall-guard'
import { CLAUDE_TELEMETRY_BLOCKED_HOSTS } from './claude-telemetry-blocklist'
import { ManagedNetworkRouting } from './managed-network-routing'
import { NetworkCaptureController, type NetworkCaptureOptions } from './network-capture-controller'
import type { ManagedConnectionTrafficRecorder } from './network-connection-traffic'
import type { ManagedConnection } from './network-forwarding'
import type { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import { NetworkLifecycleGate } from './network-lifecycle-guard'
import type { ListenerOptions, ManagedListenerKey } from './network-listeners'
import type { NetworkMonitor, TrackedNetworkEntry } from './network-monitor'
import {
  createServiceForwarding,
  finishServiceConnection,
  type NetworkServiceConnectionsDeps
} from './network-service-connections'
import type { Server } from 'node:http'

export type NetworkServiceStallGuardOverrides = Partial<
  Pick<
    ClaudeProxyStallGuardOptions,
    | 'probeProxy'
    | 'egressGuard'
    | 'probeEgress'
    | 'detectSuggestedSystemProxy'
    | 'connectHandshakeTimeoutMs'
    | 'firstByteStallTimeoutMs'
    | 'activeProbeIntervalMs'
    | 'recoveryProbeIntervalMs'
    | 'probeTimeoutMs'
    | 'stallCooldownMs'
    | 'now'
  >
>

export function createNetworkServiceClaudeStallGuard(input: {
  overrides?: NetworkServiceStallGuardOverrides
  getSettings: () => ManagedNetworkSettings
  getRouting: () => ManagedNetworkRouting
  getEndpoints?: () => Iterable<string>
  isStrictProxyMissing: () => boolean
  hasRecentTraffic?: (withinMs: number) => boolean
  onTrip: (state: ClaudeProxyGuardState) => void
}): ClaudeProxyStallGuard {
  const firstHop = (url: string) => {
    const account = input.getRouting().activeAccountProxy()
    return account?.proxyUrl === url ? account.upstreamProxyUrl : undefined
  }
  const probeProxy =
    input.overrides?.probeProxy ??
    ((url: string, timeout: number) => probeProxyProtocolResponsive(firstHop(url) ?? url, timeout))
  const egressGuard =
    input.overrides?.egressGuard ??
    new ClaudeEgressGuard({
      probeEgress:
        input.overrides?.probeEgress ??
        (process.env.VITEST
          ? async () => null
          : (url) => probeClaudeEgressWithDeps(url, { upstreamProxy: firstHop(url) })),
      now: input.overrides?.now
    })
  const detectSuggestedSystemProxy =
    input.overrides?.detectSuggestedSystemProxy ??
    createDefaultSuggestedSystemProxyDetector({
      getEndpoints: input.getEndpoints,
      probeProxy
    })

  return new ClaudeProxyStallGuard({
    ...input.overrides,
    egressGuard,
    getEgressPolicy: () => {
      const settings = input.getSettings()
      return {
        claudeIpLockPolicy: settings.claudeIpLockPolicy ?? 'strict-ip',
        claudeDnsConsistencyGuard: settings.claudeDnsConsistencyGuard !== false,
        claudeDatacenterIpBlock: settings.claudeDatacenterIpBlock === true
      }
    },
    probeProxy,
    detectSuggestedSystemProxy,
    isStrictProxyMissing: input.isStrictProxyMissing,
    hasRecentTraffic: input.hasRecentTraffic,
    isProtectionEnabled: () =>
      input.isStrictProxyMissing() || isClaudeProxyProtectionEnabled(input.getSettings()),
    resolveProxyEndpoint: async () => {
      const settings = input.getSettings()
      if (!isClaudeProxyProtectionEnabled(settings)) {
        return null
      }
      try {
        const routing = input.getRouting()
        if (settings.claudeProxy.mode === 'auto' && !settings.claudeProxy.url) {
          const resolved = await routing.refreshAutoClaudeProxy()
          return resolved.url ?? (settings.strictProxy ? settings.proxyUrl || null : null)
        }
        return routing.proxyFor('claude', 'api.anthropic.com') ?? null
      } catch {
        return null
      }
    },
    onTrip: input.onTrip
  })
}

export function countProtectedClaudeConnections(
  settings: ManagedNetworkSettings,
  connections: Iterable<ManagedConnection>
): number {
  let count = 0
  for (const { entry } of connections) {
    if (isProtectedClaudeHost(settings, entry.source, entry.host)) {
      count++
    }
  }
  return count
}

export function createClaudeStallForwardingHooks(input: {
  getSettings: () => ManagedNetworkSettings
  getGuard: () => ClaudeProxyStallGuard
}) {
  const protectedConnection = ({ entry }: ManagedConnection) =>
    isProtectedClaudeHost(input.getSettings(), entry.source, entry.host)
  return {
    firstByteStallTimeoutMs: (connection: ManagedConnection) =>
      protectedConnection(connection) ? input.getGuard().firstByteStallTimeoutMs : undefined,
    verifyProxyResponsiveOnHttpStall: (connection: ManagedConnection) =>
      input.getGuard().probeCurrentProxyResponsive(connection.resolvedRoute?.proxy ?? null),
    onFirstByteStall: (connection: ManagedConnection) => {
      if (protectedConnection(connection)) {
        const paused = input
          .getGuard()
          .reportFirstByteStall(connection.resolvedRoute?.proxy ?? null, {
            ...blockedContextFromConnection(connection),
            kind: 'tunnel_cut'
          })
        if (paused) {
          connection.entry.route = 'blocked'
        }
      }
    }
  }
}

export function buildNetworkServiceConnectionsDeps(input: {
  directory: CaptureEndpointDirectory
  capture: NetworkCaptureController
  monitor: NetworkMonitor
  socketTracker: (socket: Duplex) => void
  active: Map<string, ManagedConnection>
  connectionTraffic: ManagedConnectionTrafficRecorder
  getSettings: () => ManagedNetworkSettings
  isClosed: () => boolean
  lifecycleGate: NetworkLifecycleGate
  claudeStallGuard: ClaudeProxyStallGuard
  routing: ManagedNetworkRouting
}): NetworkServiceConnectionsDeps {
  return {
    directory: input.directory,
    capture: input.capture,
    monitor: input.monitor,
    socketTracker: input.socketTracker,
    active: input.active,
    rememberChannel: (client: Duplex, channel: CaptureChannel) =>
      input.connectionTraffic.rememberChannel(client, channel),
    reportTrafficEnd: (connection: ManagedConnection) =>
      input.connectionTraffic.report(connection, true),
    blockedHosts: () => input.getSettings().blockedHosts,
    encryptedDnsEnabled: () => input.getSettings().claudeEncryptedDnsFallback !== false,
    claudeTelemetryBlockedHosts: () =>
      input.getSettings().claudeTelemetryBlock ? CLAUDE_TELEMETRY_BLOCKED_HOSTS : [],
    isClosed: input.isClosed,
    waitUntilResumed: (signal: AbortSignal) => input.lifecycleGate.waitUntilResumed(signal),
    isProtectedClaude: ({ source, host }) =>
      isProtectedClaudeHost(input.getSettings(), source, host),
    claudeProxyStallGuard: input.claudeStallGuard,
    onActiveConnectionsChanged: () =>
      input.claudeStallGuard.setActiveClaudeConnections(
        countProtectedClaudeConnections(input.getSettings(), input.active.values())
      ),
    routeFor: (entry: TrackedNetworkEntry) => input.routing.connectionRoute(entry, input.capture)
  }
}

export function createNetworkServiceCore(input: {
  options: NetworkCaptureOptions & { claudeProxyStallGuard?: NetworkServiceStallGuardOverrides }
  directory: CaptureEndpointDirectory
  monitor: NetworkMonitor
  active: Map<string, ManagedConnection>
  listeners: Map<ManagedListenerKey, Server>
  connectionTraffic: ManagedConnectionTrafficRecorder
  httpKeepAlivePool: ManagedHttpKeepAlivePool
  getSettings: () => ManagedNetworkSettings
  isStrictProxyMissing: () => boolean
  isReady: () => boolean
  isClosed: () => boolean
  trackSocket: (socket: Duplex) => void
}) {
  let connectionsDeps!: NetworkServiceConnectionsDeps
  let routing!: ManagedNetworkRouting
  const lifecycleGate = new NetworkLifecycleGate({
    active: input.active,
    httpKeepAlivePool: input.httpKeepAlivePool,
    finish: (c, err) => finishServiceConnection(connectionsDeps, c, err)
  })
  const claudeStallGuard = createNetworkServiceClaudeStallGuard({
    overrides: input.options.claudeProxyStallGuard,
    getSettings: () => routing.effectiveSettings(),
    getRouting: () => routing,
    getEndpoints: () => input.directory.endpoints.values(),
    isStrictProxyMissing: input.isStrictProxyMissing,
    hasRecentTraffic: (withinMs) => {
      const settings = routing.effectiveSettings()
      const since = Date.now() - withinMs
      return [...input.active.values()].some(
        ({ entry, lastResponseAt = 0 }) =>
          lastResponseAt >= since && isProtectedClaudeHost(settings, entry.source, entry.host)
      )
    },
    onTrip: (trippedState) => {
      input.httpKeepAlivePool.clear()
      lifecycleGate.disconnectClaude('CLAUDE_PROXY_STALLED', {
        onDisconnect: (connection) => {
          claudeStallGuard.recordTunnelCut({
            ...blockedContextFromConnection(connection),
            reasonCode: trippedState.reason ?? 'proxy-stalled'
          })
        }
      })
    }
  })
  const resetClaudeProxyRoute = () => {
    input.httpKeepAlivePool.clear()
    lifecycleGate.disconnectClaude('PROXY_ROUTE_CHANGED')
    claudeStallGuard.onProxyConfigChanged()
  }
  const capture = new NetworkCaptureController({
    ...input.options,
    onProxyConfigChanged: () => {
      resetClaudeProxyRoute()
      input.options.onProxyConfigChanged?.()
    }
  })
  routing = new ManagedNetworkRouting(
    input.getSettings,
    input.isReady,
    input.isClosed,
    () => input.directory.endpoints.values(),
    resetClaudeProxyRoute
  )
  connectionsDeps = buildNetworkServiceConnectionsDeps({
    directory: input.directory,
    capture,
    monitor: input.monitor,
    socketTracker: input.trackSocket,
    active: input.active,
    connectionTraffic: input.connectionTraffic,
    getSettings: () => routing.effectiveSettings(),
    isClosed: input.isClosed,
    lifecycleGate,
    claudeStallGuard,
    routing
  })
  const forwarding = createServiceForwarding({
    deps: () => connectionsDeps,
    onTraffic: (connection) => input.connectionTraffic.report(connection, false),
    blockClaudeTelemetry: () => input.getSettings().claudeTelemetryBlock,
    ...createClaudeStallForwardingHooks({
      getSettings: () => routing.effectiveSettings(),
      getGuard: () => claudeStallGuard
    }),
    httpKeepAlivePool: input.httpKeepAlivePool
  })
  const listenerOptions: ListenerOptions = {
    forwarding,
    trackSocket: input.trackSocket,
    isClosed: input.isClosed,
    listeners: input.listeners,
    endpoints: input.directory.endpoints
  }
  return {
    lifecycleGate,
    claudeStallGuard,
    capture,
    routing,
    connectionsDeps,
    listenerOptions
  }
}

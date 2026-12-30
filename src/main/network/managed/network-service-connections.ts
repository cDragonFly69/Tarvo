import type { Duplex } from 'node:stream'
import type { CaptureChannel } from './capture-channels'
import type {
  ManagedConnection,
  NetworkForwarding,
  ResolvedManagedConnectionRoute
} from './network-forwarding'
import type { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import type { TrackedNetworkEntry } from './network-monitor'
import { ownsManagedEndpoint } from './network-listeners'
import {
  hostMatches,
  localListenerHost,
  loopbackHost,
  normalizeHost,
  safeNetworkError,
  validateNetworkTarget
} from './network-policy'
import { connectNetworkTarget } from './network-transport'
import { isClaudeOriginHost, isClaudeTraffic } from './network-lifecycle-guard'
import { connectWithEncryptedDnsFallback } from './claude-doh-resolver'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import {
  blockedContextFromConnection,
  type ClaudeProxyStallGuard
} from './claude-proxy-stall-guard'

export type NetworkServiceConnectionsDeps = {
  directory: { endpoints: Map<unknown, string> }
  capture: {
    queueOwnerAttribution: (
      channelKey: CaptureChannel['key'],
      entry: TrackedNetworkEntry,
      localPort: number | undefined,
      remotePort: number | undefined
    ) => void
  }
  monitor: {
    start: (
      source: CaptureChannel['source'],
      target: { host: string; port: number; protocol: string }
    ) => TrackedNetworkEntry
    finish: (entry: TrackedNetworkEntry, error?: string) => void
  }
  socketTracker: (socket: Duplex) => void
  active: Map<string, ManagedConnection>
  rememberChannel: (client: Duplex, channel: CaptureChannel) => void
  reportTrafficEnd: (connection: ManagedConnection, error?: unknown) => void
  blockedHosts: () => readonly string[]
  claudeTelemetryBlockedHosts?: () => readonly string[]
  isClosed: () => boolean
  waitUntilResumed?: (signal: AbortSignal) => Promise<void>
  encryptedDnsEnabled?: () => boolean
  isProtectedClaude?: (host: string) => boolean
  claudeProxyStallGuard?: ClaudeProxyStallGuard
  onActiveConnectionsChanged?: () => void
  routeFor: (
    entry: TrackedNetworkEntry,
    pinnedProxy?: string
  ) => Promise<{ proxy?: string; upstreamProxy?: string; proxyEndpoint?: string }>
}

export function beginServiceConnection(
  deps: NetworkServiceConnectionsDeps,
  channel: CaptureChannel,
  host: string,
  port: number,
  protocol: string,
  client: Duplex
): ManagedConnection {
  validateNetworkTarget(host, port)
  const own = [...deps.directory.endpoints.values()].some(
    (u) => localListenerHost(host) && Number(new URL(u).port) === port
  )
  if (own) {
    throw new Error('Proxy loop refused.')
  }
  const entry = deps.monitor.start(channel.source, { host: normalizeHost(host), port, protocol })
  if (channel.processName) {
    entry.processName = channel.processName
  } else if (channel.source === 'executor' && !channel.ephemeral) {
    const socket = client as Duplex & { localPort?: number; remotePort?: number }
    deps.capture.queueOwnerAttribution(channel.key, entry, socket.localPort, socket.remotePort)
  }
  const active: ManagedConnection = { entry, client, abort: new AbortController() }
  deps.rememberChannel(client, channel)
  deps.active.set(entry.id, active)
  deps.onActiveConnectionsChanged?.()
  const abandon = () => {
    active.abort.abort()
    finishServiceConnection(deps, active)
    active.upstream?.destroy()
  }
  client.once('close', abandon)
  active.detach = () => client.off('close', abandon)
  const isBlockedHost =
    hostMatches(entry.host, deps.blockedHosts()) ||
    (channel.source === 'claude' &&
      Boolean(deps.claudeTelemetryBlockedHosts) &&
      hostMatches(entry.host, deps.claudeTelemetryBlockedHosts!()))
  if (isBlockedHost) {
    entry.route = 'blocked'
    deps.monitor.finish(entry)
  }
  return active
}

export async function resolveServiceConnectionRoute(
  deps: NetworkServiceConnectionsDeps,
  active: ManagedConnection,
  pinnedProxy?: string
): Promise<ResolvedManagedConnectionRoute> {
  const { entry } = active
  const protectedClaude =
    entry.source === 'claude' && !loopbackHost(entry.host) && deps.isProtectedClaude?.(entry.host)
  const strictOff = isClaudeTraffic(entry) && deps.claudeProxyStallGuard?.enforceStrictProxy()
  if ((protectedClaude || strictOff) && deps.claudeProxyStallGuard) {
    try {
      deps.claudeProxyStallGuard.assertAllowed(blockedContextFromConnection(active))
    } catch (error) {
      entry.route = 'blocked'
      throw error
    }
  }
  let proxy: string | undefined
  let upstreamProxy: string | undefined
  let proxyEndpoint: string | undefined
  try {
    const routed = await deps.routeFor(entry, pinnedProxy)
    proxy = routed.proxy
    upstreamProxy = routed.upstreamProxy
    proxyEndpoint = routed.proxyEndpoint
  } catch (error) {
    if (protectedClaude && deps.claudeProxyStallGuard) {
      entry.route = 'blocked'
      deps.claudeProxyStallGuard.reportConnectionError(
        error,
        null,
        blockedContextFromConnection(active, null)
      )
    }
    throw error
  }
  const cancelled = () => deps.isClosed() || active.abort.signal.aborted || active.client.destroyed
  if (cancelled()) {
    throw new Error('Connection cancelled.')
  }
  if (proxy && ownsManagedEndpoint(deps.directory.endpoints.values(), proxy)) {
    throw new Error('Proxy loop refused.')
  }
  if (upstreamProxy && ownsManagedEndpoint(deps.directory.endpoints.values(), upstreamProxy)) {
    throw new Error('Proxy loop refused.')
  }
  const effectiveProxy = proxy ?? upstreamProxy
  if (protectedClaude && !effectiveProxy) {
    entry.route = 'blocked'
    const error = new TavroShieldBlockedError(
      'SHIELD_NO_PROXY_CONFIGURED',
      '代理已断开或未配置，已自动拦住 Claude 请求以保护您的网络与隐私。'
    )
    deps.claudeProxyStallGuard?.reportConnectionError(
      error,
      null,
      blockedContextFromConnection(active, null)
    )
    throw error
  }
  const route: 'direct' | 'proxy' = effectiveProxy ? 'proxy' : 'direct'
  entry.route = route
  entry.routeEvidence = 'connection'
  if (proxyEndpoint) {
    entry.proxyEndpoint = proxyEndpoint
  } else {
    delete entry.proxyEndpoint
  }
  const resolved: ResolvedManagedConnectionRoute = {
    route,
    proxy,
    upstreamProxy,
    proxyEndpoint,
    pinnedProxy
  }
  active.resolvedRoute = resolved
  return resolved
}

export async function connectServiceConnection(
  deps: NetworkServiceConnectionsDeps,
  active: ManagedConnection,
  pinnedProxy?: string
): Promise<Duplex> {
  const { entry } = active
  const resolved =
    active.resolvedRoute && active.resolvedRoute.pinnedProxy === pinnedProxy
      ? active.resolvedRoute
      : await resolveServiceConnectionRoute(deps, active, pinnedProxy)
  const cancelled = () => deps.isClosed() || active.abort.signal.aborted || active.client.destroyed
  if (cancelled()) {
    throw new Error('Connection cancelled.')
  }
  if (!loopbackHost(entry.host) && deps.waitUntilResumed) {
    await deps.waitUntilResumed(active.abort.signal)
    if (cancelled()) {
      throw new Error('Connection cancelled.')
    }
  }
  const protectedClaude =
    entry.source === 'claude' && !loopbackHost(entry.host) && deps.isProtectedClaude?.(entry.host)
  if (protectedClaude && deps.claudeProxyStallGuard) {
    try {
      await deps.claudeProxyStallGuard.assertEgressAllowed(
        resolved.proxy ?? null,
        blockedContextFromConnection(active, resolved.proxy ?? null)
      )
    } catch (error) {
      entry.route = 'blocked'
      throw error
    }
  }
  let upstream: Duplex
  try {
    const connectOpts = {
      ...(protectedClaude && deps.claudeProxyStallGuard
        ? { timeoutMs: deps.claudeProxyStallGuard.connectHandshakeTimeoutMs }
        : {}),
      ...(resolved.upstreamProxy ? { upstreamProxy: resolved.upstreamProxy } : {})
    }
    upstream = await connectWithEncryptedDnsFallback({
      host: entry.host,
      port: Number(entry.port),
      proxy: resolved.proxy,
      upstreamProxy: resolved.upstreamProxy,
      protectedClaude: Boolean(protectedClaude),
      encryptedDnsEnabled: deps.encryptedDnsEnabled?.() === true,
      isClaudeOrigin: isClaudeOriginHost(entry.host),
      isBlocked: (address) => hostMatches(address, deps.blockedHosts()),
      isCancelled: cancelled,
      signal: active.abort.signal,
      dial: (target) =>
        connectNetworkTarget(
          target,
          Number(entry.port),
          resolved.proxy,
          active.abort.signal,
          connectOpts
        )
    })
  } catch (error) {
    if (protectedClaude && deps.claudeProxyStallGuard) {
      if (
        deps.claudeProxyStallGuard.reportConnectionError(
          error,
          resolved.proxy ?? null,
          blockedContextFromConnection(active, resolved.proxy ?? null)
        )
      ) {
        entry.route = 'blocked'
      }
    }
    throw error
  }
  deps.socketTracker(upstream)
  active.upstream = upstream
  if (cancelled()) {
    upstream.destroy()
    throw new Error('Connection cancelled.')
  }
  return upstream
}

export function finishServiceConnection(
  deps: NetworkServiceConnectionsDeps,
  active: ManagedConnection,
  error?: unknown
): void {
  active.countBytes?.()
  deps.reportTrafficEnd(active, error)
  deps.monitor.finish(active.entry, error ? safeNetworkError(error) : undefined)
  active.detach?.()
  deps.active.delete(active.entry.id)
  deps.onActiveConnectionsChanged?.()
}

export function createServiceForwarding(options: {
  deps: () => NetworkServiceConnectionsDeps
  onTraffic: (connection: ManagedConnection) => void
  blockClaudeTelemetry: () => boolean
  firstByteStallTimeoutMs?: (connection: ManagedConnection) => number | undefined
  verifyProxyResponsiveOnHttpStall?: (connection: ManagedConnection) => Promise<boolean>
  onFirstByteStall?: (connection: ManagedConnection) => void
  httpKeepAlivePool: ManagedHttpKeepAlivePool
}): NetworkForwarding {
  return {
    begin: (channel, host, port, protocol, client) =>
      beginServiceConnection(options.deps(), channel, host, port, protocol, client),
    resolveRoute: (connection) => resolveServiceConnectionRoute(options.deps(), connection),
    connect: (connection) => connectServiceConnection(options.deps(), connection),
    finish: (connection, error) => finishServiceConnection(options.deps(), connection, error),
    onTraffic: options.onTraffic,
    blockClaudeTelemetry: options.blockClaudeTelemetry,
    firstByteStallTimeoutMs: options.firstByteStallTimeoutMs,
    verifyProxyResponsiveOnHttpStall: options.verifyProxyResponsiveOnHttpStall,
    onFirstByteStall: options.onFirstByteStall,
    httpKeepAlivePool: options.httpKeepAlivePool
  }
}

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
  isClosed: () => boolean
  waitUntilResumed?: (signal: AbortSignal) => Promise<void>
  routeFor: (
    entry: TrackedNetworkEntry,
    pinnedProxy?: string
  ) => Promise<{ proxy?: string; proxyEndpoint?: string }>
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
  const abandon = () => {
    active.abort.abort()
    finishServiceConnection(deps, active)
    active.upstream?.destroy()
  }
  client.once('close', abandon)
  active.detach = () => client.off('close', abandon)
  if (hostMatches(entry.host, deps.blockedHosts())) {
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
  const { proxy, proxyEndpoint } = await deps.routeFor(entry, pinnedProxy)
  const cancelled = () => deps.isClosed() || active.abort.signal.aborted || active.client.destroyed
  if (cancelled()) {
    throw new Error('Connection cancelled.')
  }
  if (proxy && ownsManagedEndpoint(deps.directory.endpoints.values(), proxy)) {
    throw new Error('Proxy loop refused.')
  }
  const route: 'direct' | 'proxy' = proxy ? 'proxy' : 'direct'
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
  const upstream = await connectNetworkTarget(
    entry.host,
    Number(entry.port),
    resolved.proxy,
    active.abort.signal
  )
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
}

export function createServiceForwarding(options: {
  deps: () => NetworkServiceConnectionsDeps
  onTraffic: (connection: ManagedConnection) => void
  blockClaudeTelemetry: () => boolean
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
    httpKeepAlivePool: options.httpKeepAlivePool
  }
}

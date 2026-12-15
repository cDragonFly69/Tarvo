import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type {
  ClaudeLeakHealthReport,
  ManagedNetworkSettings,
  ManagedNetworkStatus,
  NetworkSource
} from '../../../shared/network/managed-network'
import type { CaptureChannel, CaptureChannelKey } from './capture-channels'
import { ManagedNetworkRouting } from './managed-network-routing'
import { saveManagedNetworkSettings } from './managed-network-settings-save'
import {
  NetworkCaptureController,
  type NetworkCaptureOptions,
  type ResolvedHttpRoute
} from './network-capture-controller'
import { NetworkMonitor } from './network-monitor'
import { NetworkSettingsStore } from './network-settings-store'
import { connectNetworkTarget } from './network-transport'
import type { ManagedConnection, NetworkForwarding } from './network-forwarding'
import {
  closeManagedProxyServers,
  openManagedProxyListeners,
  ownsManagedEndpoint,
  type ManagedNetworkSource
} from './network-listeners'
import {
  hostMatches,
  loopbackHost,
  normalizeHost,
  safeNetworkError,
  validateNetworkTarget
} from './network-policy'

export type { ManagedNetworkSource, ResolvedHttpRoute }
export type NetworkServiceOptions = NetworkCaptureOptions

type ChatSocketPorts = Duplex & { localPort?: number; remotePort?: number }

export class NetworkService {
  readonly monitor = new NetworkMonitor()
  private readonly settings: NetworkSettingsStore
  private activeSettings: ManagedNetworkSettings
  private readonly capture: NetworkCaptureController
  private readonly routing: ManagedNetworkRouting
  private readonly listeners = new Map<CaptureChannelKey, Server>()
  private readonly endpoints = new Map<CaptureChannelKey, string>()
  private readonly sockets = new Set<Duplex>()
  private readonly active = new Map<string, ManagedConnection>()
  private closed = false
  private ready = false
  private startup?: Promise<void>
  private readonly forwarding: NetworkForwarding = {
    begin: (...args) => this.begin(...args),
    connect: (connection) => this.connect(connection),
    finish: (connection, error) => this.finish(connection, error)
  }

  constructor(settingsPath: string, options: NetworkServiceOptions = {}) {
    this.settings = new NetworkSettingsStore(settingsPath)
    this.settings.loadBeforeReady()
    this.activeSettings = this.settings.snapshot().settings
    this.capture = new NetworkCaptureController(options)
    this.routing = new ManagedNetworkRouting(
      () => this.activeSettings,
      () => this.ready,
      () => this.closed,
      () => this.endpoints.values()
    )
  }

  async start(): Promise<void> {
    if (this.closed) {
      throw new Error('The managed network proxy cannot be started.')
    }
    if (this.ready) {
      return
    }
    this.startup ??= this.openListeners().finally(() => {
      this.startup = undefined
    })
    await this.startup
  }

  private async openListeners(): Promise<void> {
    try {
      await openManagedProxyListeners({
        forwarding: this.forwarding,
        trackSocket: (socket) => this.track(socket),
        isClosed: () => this.closed,
        listeners: this.listeners,
        endpoints: this.endpoints
      })
      this.ready = true
      if (this.activeSettings.claudeProxy.mode === 'auto') {
        void this.routing.refreshAutoClaudeProxy()
      }
    } catch (error) {
      await this.closeListeners()
      throw error
    }
  }

  endpoint(source: ManagedNetworkSource): string {
    const endpoint = this.endpoints.get(source)
    if (!endpoint || !this.ready || this.closed) {
      throw new Error('The managed network proxy is unavailable.')
    }
    return endpoint
  }

  channelEndpoint(key: CaptureChannelKey): string | undefined {
    if (!this.ready || this.closed) {
      return undefined
    }
    return this.endpoints.get(key)
  }

  ownsEndpoint(value: string): boolean {
    return ownsManagedEndpoint(this.endpoints.values(), value)
  }

  captureSessionCovered(source: NetworkSource): boolean {
    if (!this.ready || this.closed) {
      return false
    }
    return this.routing.isStrictSource(source) || this.capture.policySupportedSync()
  }

  capturePolicySupportedSync(): boolean {
    return this.capture.policySupportedSync()
  }

  async captureRoutingSupported(): Promise<boolean> {
    if (!this.ready || this.closed) {
      return false
    }
    return this.capture.routingSupported()
  }

  async resolveRouteForSource(source: NetworkSource, url: string): Promise<ResolvedHttpRoute> {
    if (!this.ready || this.closed) {
      return { kind: 'unresolved' }
    }
    return this.routing.isStrictSource(source)
      ? this.routing.resolveStrictUrlRoute(source, url)
      : this.capture.resolveUrlRoute(url)
  }

  get protectionActive(): boolean {
    return this.activeSettings.strictProxy
  }

  get claudeProxyMode(): ManagedNetworkSettings['claudeProxy']['mode'] {
    return this.activeSettings.claudeProxy.mode
  }

  snapshot() {
    for (const connection of this.active.values()) {
      connection.countBytes?.()
    }
    return this.monitor.snapshot()
  }

  settingsSnapshot(): ManagedNetworkStatus {
    return { ...this.settings.snapshot(), protectionActive: this.protectionActive }
  }

  saveSettings(raw: unknown): Promise<ManagedNetworkStatus> {
    return saveManagedNetworkSettings({
      raw,
      store: this.settings,
      previous: this.activeSettings,
      protectionActive: this.protectionActive,
      endpoints: this.endpoints.values(),
      start: () => this.start(),
      activeConnections: () => this.active.values(),
      finish: (connection, error) => this.finish(connection, error),
      applyActiveSettings: (settings) => {
        this.activeSettings = settings
      },
      snapshot: () => this.settingsSnapshot()
    })
  }

  async close(): Promise<void> {
    this.closed = true
    // A listener still binding must be settled before its handle can be retired.
    await this.startup?.catch(() => {})
    await this.closeListeners()
  }

  private async closeListeners(): Promise<void> {
    this.ready = false
    this.capture.close()
    for (const connection of this.active.values()) {
      connection.countBytes?.()
      this.monitor.finish(connection.entry)
      connection.abort.abort()
    }
    for (const socket of this.sockets) {
      socket.destroy()
    }
    await closeManagedProxyServers(this.listeners.values())
    this.listeners.clear()
    this.endpoints.clear()
  }

  private track(socket: Duplex) {
    this.sockets.add(socket)
    socket.once('close', () => this.sockets.delete(socket))
  }

  proxyFor(source: NetworkSource, host: string): string | undefined {
    return this.routing.proxyFor(source, host)
  }

  healthCheck(): Promise<ClaudeLeakHealthReport> {
    return this.routing.healthCheck()
  }

  private begin(
    channel: CaptureChannel,
    host: string,
    port: number,
    protocol: string,
    client: Duplex
  ): ManagedConnection {
    validateNetworkTarget(host, port)
    if (
      [...this.endpoints.values()].some(
        (u) => loopbackHost(host) && Number(new URL(u).port) === port
      )
    ) {
      throw new Error('Proxy loop refused.')
    }
    const entry = this.monitor.start(channel.source, {
      host: normalizeHost(host),
      port,
      protocol
    })
    if (channel.processName) {
      entry.processName = channel.processName
    } else if (channel.source === 'executor') {
      const socket = client as ChatSocketPorts
      this.capture.queueOwnerAttribution(channel.key, entry, socket.localPort, socket.remotePort)
    }
    const active: ManagedConnection = { entry, client, abort: new AbortController() }
    this.active.set(entry.id, active)
    const abandon = () => {
      active.abort.abort()
      this.finish(active)
      active.upstream?.destroy()
    }
    client.once('close', abandon)
    active.detach = () => client.off('close', abandon)
    if (hostMatches(entry.host, this.activeSettings.blockedHosts)) {
      entry.route = 'blocked'
      this.monitor.finish(entry)
    }
    return active
  }

  private finish(active: ManagedConnection, error?: unknown) {
    active.countBytes?.()
    this.monitor.finish(active.entry, error ? safeNetworkError(error) : undefined)
    active.detach?.()
    this.active.delete(active.entry.id)
  }

  private async connect(active: ManagedConnection) {
    const { entry } = active
    let proxy: string | undefined
    let proxyEndpoint: string | undefined
    if (this.routing.isStrictSource(entry.source)) {
      if (entry.source === 'claude') {
        await this.routing.prepareClaudeAutoRoute(entry.host)
      }
      proxy = this.routing.proxyFor(entry.source, entry.host)
      if (proxy) {
        proxyEndpoint = new URL(proxy).origin
      }
    } else {
      const route = await this.capture.route(
        entry.host,
        Number(entry.port),
        entry.protocol === 'HTTP' ? 'http' : 'https'
      )
      if (route.route === 'proxy') {
        proxy = route.proxyUrl
        proxyEndpoint = route.proxyEndpoint
      }
    }
    if (this.closed || active.abort.signal.aborted || active.client.destroyed) {
      throw new Error('Connection cancelled.')
    }
    if (proxy && ownsManagedEndpoint(this.endpoints.values(), proxy)) {
      throw new Error('Proxy loop refused.')
    }
    entry.route = proxy ? 'proxy' : 'direct'
    entry.routeEvidence = 'connection'
    if (proxyEndpoint) {
      entry.proxyEndpoint = proxyEndpoint
    }
    const upstream = await connectNetworkTarget(
      entry.host,
      Number(entry.port),
      proxy,
      active.abort.signal
    )
    this.track(upstream)
    active.upstream = upstream
    if (this.closed || active.abort.signal.aborted || active.client.destroyed) {
      upstream.destroy()
      throw new Error('Connection cancelled.')
    }
    return upstream
  }
}

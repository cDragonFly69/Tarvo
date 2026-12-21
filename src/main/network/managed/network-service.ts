import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type {
  ClaudeLeakHealthReport,
  ManagedNetworkSettings,
  ManagedNetworkStatus,
  NetworkSource
} from '../../../shared/network/managed-network'
import { withShieldLaunch, type ShieldRequest } from '../../security/shield/shield-launch'
import type { ShieldAccountRoute } from '../../security/shield/shield-types'
import { CaptureEndpointDirectory } from './capture-endpoint-directory'
import { CAPTURE_CHANNELS, type CaptureChannel, type CaptureChannelKey } from './capture-channels'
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
  withAccountListener,
  withExecutorDownload,
  type ListenerOptions,
  type ManagedListenerKey,
  type ManagedNetworkSource
} from './network-listeners'
import {
  hostMatches,
  localListenerHost,
  normalizeHost,
  safeNetworkError,
  validateNetworkTarget
} from './network-policy'

export type { ManagedNetworkSource, ResolvedHttpRoute }
export type NetworkServiceOptions = NetworkCaptureOptions

export class NetworkService {
  readonly monitor = new NetworkMonitor()
  private readonly settings: NetworkSettingsStore
  private activeSettings: ManagedNetworkSettings
  readonly capture: NetworkCaptureController
  private readonly routing: ManagedNetworkRouting
  private readonly listeners = new Map<ManagedListenerKey, Server>()
  private readonly directory = new CaptureEndpointDirectory()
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
  private readonly listenerOptions: ListenerOptions = {
    forwarding: this.forwarding,
    trackSocket: (socket) => this.track(socket),
    isClosed: () => this.closed,
    listeners: this.listeners,
    endpoints: this.directory.endpoints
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
      () => this.directory.endpoints.values()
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
      this.directory.auth.reset(CAPTURE_CHANNELS.map((channel) => channel.key))
      await openManagedProxyListeners({
        ...this.listenerOptions,
        auth: this.directory.auth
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
    if (!this.ready || this.closed) {
      throw new Error('The managed network proxy is unavailable.')
    }
    return this.directory.endpoint(source)
  }

  channelEndpoint(key: CaptureChannelKey): string | undefined {
    return this.ready && !this.closed ? this.directory.channelEndpoint(key) : undefined
  }

  channelProxyUrl(key: CaptureChannelKey): string | undefined {
    return this.ready && !this.closed ? this.directory.channelProxyUrl(key) : undefined
  }

  channelCredential(key: CaptureChannelKey) {
    return this.ready && !this.closed ? this.directory.channelCredential(key) : undefined
  }

  ownsEndpoint(value: string): boolean {
    return this.directory.ownsEndpoint(value)
  }

  async captureRoutingSupported(): Promise<boolean> {
    if (!this.ready || this.closed) {
      return false
    }
    return this.capture.routingSupported()
  }

  captureUpstreamPolicies() {
    return this.capture.upstreamPolicies()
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

  async withExecutorDownload<T>(onDownload: () => void, run: (endpoint: string) => Promise<T>) {
    await this.start()
    return withExecutorDownload(this.listenerOptions, onDownload, run)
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
      endpoints: this.directory.endpoints.values(),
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
    await closeManagedProxyServers(this.listenerOptions.listeners.values())
    this.listenerOptions.listeners.clear()
    this.directory.clear()
  }

  private track(socket: Duplex) {
    this.sockets.add(socket)
    socket.once('close', () => this.sockets.delete(socket))
  }

  proxyFor(source: NetworkSource, host: string, account?: ShieldAccountRoute): string | undefined {
    return this.routing.proxyFor(source, host, account)
  }

  /** Keep the account listener alive until the session callback settles. */
  withShieldSession<T>(request: ShieldRequest, run: () => Promise<T>) {
    return withShieldLaunch(
      request,
      async (upstream, start) => {
        await this.start()
        const connect = (connection: ManagedConnection) => this.connect(connection, upstream)
        return withAccountListener(this.listenerOptions, connect, start)
      },
      run
    )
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
      [...this.directory.endpoints.values()].some(
        (u) => localListenerHost(host) && Number(new URL(u).port) === port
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
    } else if (channel.source === 'executor' && !channel.ephemeral) {
      const socket = client as Duplex & { localPort?: number; remotePort?: number }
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

  private async connect(active: ManagedConnection, pinnedProxy?: string) {
    const { entry } = active
    const { proxy, proxyEndpoint } = await this.routing.connectionRoute(
      entry,
      this.capture,
      pinnedProxy
    )
    if (this.closed || active.abort.signal.aborted || active.client.destroyed) {
      throw new Error('Connection cancelled.')
    }
    if (proxy && ownsManagedEndpoint(this.directory.endpoints.values(), proxy)) {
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

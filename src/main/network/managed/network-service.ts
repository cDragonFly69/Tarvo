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
import type { CaptureChannel, CaptureChannelKey } from './capture-channels'
import { ManagedNetworkRouting } from './managed-network-routing'
import {
  NetworkCaptureController,
  type NetworkCaptureOptions,
  type ResolvedHttpRoute
} from './network-capture-controller'
import { NetworkMonitor, type TrackedNetworkEntry } from './network-monitor'
import { NetworkSettingsStore } from './network-settings-store'
import {
  beginServiceConnection,
  connectServiceConnection,
  finishServiceConnection,
  resolveServiceConnectionRoute
} from './network-service-connections'
import {
  ManagedConnectionTrafficRecorder,
  type ManagedConnectionTrafficObserver
} from './network-connection-traffic'
import type { ManagedConnection, NetworkForwarding } from './network-forwarding'
import { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import {
  withAccountListener,
  withExecutorDownload,
  type ListenerOptions,
  type ManagedListenerKey,
  type ManagedNetworkSource
} from './network-listeners'
import {
  closeNetworkServiceListeners,
  openNetworkServiceListeners,
  saveManagedNetworkServiceSettings
} from './network-service-lifecycle'
import { NetworkLifecycleGate, type DisconnectExternalOptions } from './network-lifecycle-guard'

export type { ManagedNetworkSource, ResolvedHttpRoute }

export type {
  ManagedConnectionTraffic,
  ManagedConnectionTrafficObserver
} from './network-connection-traffic'

export type NetworkServiceOptions = NetworkCaptureOptions & {
  onConnectionTraffic?: ManagedConnectionTrafficObserver
}

export class NetworkService {
  readonly monitor = new NetworkMonitor()
  private readonly settings: NetworkSettingsStore
  private readonly startupProtectionActive: boolean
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
  private readonly connectionTraffic = new ManagedConnectionTrafficRecorder()
  private readonly httpKeepAlivePool = new ManagedHttpKeepAlivePool()
  private readonly lifecycleGate: NetworkLifecycleGate
  private readonly forwarding: NetworkForwarding = {
    begin: (channel, host, port, protocol, client) =>
      beginServiceConnection(this.connectionsDeps(), channel, host, port, protocol, client),
    resolveRoute: (connection) => resolveServiceConnectionRoute(this.connectionsDeps(), connection),
    connect: (connection) => connectServiceConnection(this.connectionsDeps(), connection),
    finish: (connection, error) =>
      finishServiceConnection(this.connectionsDeps(), connection, error),
    onTraffic: (connection) => this.connectionTraffic.report(connection, false),
    httpKeepAlivePool: this.httpKeepAlivePool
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
    this.startupProtectionActive = this.activeSettings.strictProxy
    this.lifecycleGate = new NetworkLifecycleGate({
      active: this.active,
      httpKeepAlivePool: this.httpKeepAlivePool,
      finish: (connection, error) => this.finish(connection, error)
    })
    this.capture = new NetworkCaptureController({
      ...options,
      onProxyConfigChanged: () => {
        this.httpKeepAlivePool.clear()
        this.disconnectClaudeConnections('PROXY_ROUTE_CHANGED')
        options.onProxyConfigChanged?.()
      }
    })
    this.connectionTraffic.setObserver(options.onConnectionTraffic)
    this.routing = new ManagedNetworkRouting(
      () => this.activeSettings,
      () => this.ready,
      () => this.closed,
      () => this.directory.endpoints.values(),
      () => {
        this.httpKeepAlivePool.clear()
        this.disconnectClaudeConnections('PROXY_ROUTE_CHANGED')
      }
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
      await openNetworkServiceListeners({
        directory: this.directory,
        listenerOptions: this.listenerOptions,
        onReady: () => (this.ready = true)
      })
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
    return this.ready && !this.closed && this.capture.routingSupported()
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

  setConnectionTrafficObserver(observer: ManagedConnectionTrafficObserver | undefined): void {
    this.connectionTraffic.setObserver(observer)
  }

  get protectionActive(): boolean {
    return this.startupProtectionActive
  }

  /** Live strict-proxy routing state: takes effect immediately on save without requiring restart. */
  get strictRoutingActive(): boolean {
    return this.activeSettings.strictProxy
  }

  async withExecutorDownload<T>(onDownload: () => void, run: (endpoint: string) => Promise<T>) {
    await this.start()
    return withExecutorDownload(this.listenerOptions, onDownload, run)
  }

  get claudeProxyMode(): ManagedNetworkSettings['claudeProxy']['mode'] {
    return this.activeSettings.claudeProxy.mode
  }

  get isSuspended(): boolean {
    return this.lifecycleGate.isSuspended
  }

  disconnectExternalConnections(reasonCode: string, options?: DisconnectExternalOptions): number {
    return this.lifecycleGate.disconnectExternal(reasonCode, options)
  }

  disconnectClaudeConnections(reasonCode = 'CLAUDE_ACCOUNT_SWITCHED'): number {
    return this.lifecycleGate.disconnectClaude(reasonCode)
  }

  handleSystemSuspend(): number {
    return this.lifecycleGate.handleSuspend()
  }

  handleSystemResume(reverifyEgress?: () => Promise<unknown>): Promise<void> {
    return this.lifecycleGate.handleResume(reverifyEgress)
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
    return saveManagedNetworkServiceSettings({
      raw,
      settings: this.settings,
      previous: this.activeSettings,
      protectionActive: this.protectionActive,
      endpoints: this.directory.endpoints.values(),
      start: () => this.start(),
      activeConnections: () => this.active.values(),
      finish: (connection, error) => this.finish(connection, error),
      applyActiveSettings: (settings) => {
        this.activeSettings = settings
        this.httpKeepAlivePool.clear()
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
    this.httpKeepAlivePool.clear()
    await closeNetworkServiceListeners({
      directory: this.directory,
      listenerOptions: this.listenerOptions,
      capture: this.capture,
      active: this.active,
      monitor: this.monitor,
      sockets: this.sockets as Set<NodeJS.ReadWriteStream & { destroy: () => void }>
    })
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
        const resolveRoute = (connection: ManagedConnection) =>
          resolveServiceConnectionRoute(this.connectionsDeps(), connection, upstream)
        const connect = (connection: ManagedConnection) =>
          connectServiceConnection(this.connectionsDeps(), connection, upstream)
        return withAccountListener(this.listenerOptions, connect, start, resolveRoute)
      },
      run
    )
  }

  healthCheck(): Promise<ClaudeLeakHealthReport> {
    return this.routing.healthCheck()
  }
  private connectionsDeps() {
    return {
      directory: this.directory,
      capture: this.capture,
      monitor: this.monitor,
      socketTracker: (socket: Duplex) => this.track(socket),
      active: this.active,
      rememberChannel: (client: Duplex, channel: CaptureChannel) =>
        this.connectionTraffic.rememberChannel(client, channel),
      reportTrafficEnd: (connection: ManagedConnection, error?: unknown) => {
        this.connectionTraffic.report(connection, true)
        void error
      },
      blockedHosts: () => this.activeSettings.blockedHosts,
      isClosed: () => this.closed,
      waitUntilResumed: (signal: AbortSignal) => this.lifecycleGate.waitUntilResumed(signal),
      routeFor: (entry: TrackedNetworkEntry, pinnedProxy?: string) =>
        this.routing.connectionRoute(entry, this.capture, pinnedProxy)
    }
  }

  private finish(active: ManagedConnection, error?: unknown): void {
    finishServiceConnection(this.connectionsDeps(), active, error)
  }
}

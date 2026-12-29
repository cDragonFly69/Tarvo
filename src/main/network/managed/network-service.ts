import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type {
  ClaudeLeakHealthReport,
  ClaudeProxyGuardState,
  ManagedNetworkSettings,
  ManagedNetworkStatus,
  NetworkSource
} from '../../../shared/network/managed-network'
import type { ShieldRequest } from '../../security/shield/shield-launch'
import type { ShieldAccountRoute } from '../../security/shield/shield-types'
import { CaptureEndpointDirectory } from './capture-endpoint-directory'
import type { CaptureChannelKey } from './capture-channels'
import type { ManagedNetworkRouting } from './managed-network-routing'
import type {
  NetworkCaptureController,
  NetworkCaptureOptions,
  ResolvedHttpRoute
} from './network-capture-controller'
import { NetworkMonitor } from './network-monitor'
import { NetworkSettingsStore } from './network-settings-store'
import { createServiceForwarding, finishServiceConnection } from './network-service-connections'
import {
  ManagedConnectionTrafficRecorder,
  type ManagedConnectionTrafficObserver
} from './network-connection-traffic'
import type { ManagedConnection } from './network-forwarding'
import { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import {
  withExecutorDownload,
  type ListenerOptions,
  type ManagedListenerKey,
  type ManagedNetworkSource
} from './network-listeners'
import {
  closeNetworkServiceListeners,
  openNetworkServiceListeners,
  runShieldSessionWithListener,
  saveManagedNetworkServiceSettings
} from './network-service-lifecycle'
import type { DisconnectExternalOptions, NetworkLifecycleGate } from './network-lifecycle-guard'
import type { ClaudeProxyStallGuard } from './claude-proxy-stall-guard'
import {
  createClaudeStallForwardingHooks,
  createNetworkServiceCore,
  type NetworkServiceStallGuardOverrides
} from './claude-proxy-stall-guard-factory'
import type { NetworkServiceConnectionsDeps } from './network-service-connections'

export type { ManagedNetworkSource, ResolvedHttpRoute }

export type {
  ManagedConnectionTraffic,
  ManagedConnectionTrafficObserver
} from './network-connection-traffic'

export type NetworkServiceOptions = NetworkCaptureOptions & {
  onConnectionTraffic?: ManagedConnectionTrafficObserver
  claudeProxyStallGuard?: NetworkServiceStallGuardOverrides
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
  private readonly claudeStallGuard: ClaudeProxyStallGuard
  private readonly connectionsDepsObj: NetworkServiceConnectionsDeps
  private readonly forwarding = createServiceForwarding({
    deps: () => this.connectionsDepsObj,
    onTraffic: (connection) => this.connectionTraffic.report(connection, false),
    blockClaudeTelemetry: () => this.activeSettings.claudeTelemetryBlock,
    ...createClaudeStallForwardingHooks({
      getSettings: () => this.activeSettings,
      getGuard: () => this.claudeStallGuard
    }),
    httpKeepAlivePool: this.httpKeepAlivePool
  })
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
    this.connectionTraffic.setObserver(options.onConnectionTraffic)
    const core = createNetworkServiceCore({
      options,
      directory: this.directory,
      monitor: this.monitor,
      active: this.active,
      connectionTraffic: this.connectionTraffic,
      httpKeepAlivePool: this.httpKeepAlivePool,
      getSettings: () => this.activeSettings,
      isReady: () => this.ready,
      isClosed: () => this.closed,
      trackSocket: (socket) => this.track(socket)
    })
    this.lifecycleGate = core.lifecycleGate
    this.claudeStallGuard = core.claudeStallGuard
    this.capture = core.capture
    this.routing = core.routing
    this.connectionsDepsObj = core.connectionsDeps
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
  get strictRoutingActive(): boolean {
    return this.activeSettings.strictProxy
  }
  get claudeProxyMode(): ManagedNetworkSettings['claudeProxy']['mode'] {
    return this.activeSettings.claudeProxy.mode
  }
  get claudeProcessGuard(): boolean {
    return this.activeSettings.claudeProcessGuard
  }
  get claudeTelemetryBlock(): boolean {
    return this.activeSettings.claudeTelemetryBlock
  }
  get isSuspended(): boolean {
    return this.lifecycleGate.isSuspended
  }
  async withExecutorDownload<T>(onDownload: () => void, run: (endpoint: string) => Promise<T>) {
    await this.start()
    return withExecutorDownload(this.listenerOptions, onDownload, run)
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
  claudeProxyGuardState(): ClaudeProxyGuardState {
    return this.claudeStallGuard.snapshot()
  }
  subscribeClaudeProxyGuard(listener: (state: ClaudeProxyGuardState) => void): () => void {
    return this.claudeStallGuard.subscribe(listener)
  }
  recheckClaudeProxyGuard(): Promise<ClaudeProxyGuardState> {
    return this.claudeStallGuard.checkRecoveryNow(true)
  }
  clearClaudeProxyBlockedLog(): ClaudeProxyGuardState {
    return this.claudeStallGuard.clearBlockedLog()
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
      finish: (c, err) => finishServiceConnection(this.connectionsDepsObj, c, err),
      applyActiveSettings: (settings) => {
        this.activeSettings = settings
        this.httpKeepAlivePool.clear()
        this.claudeStallGuard.onProxyConfigChanged()
      },
      snapshot: () => this.settingsSnapshot()
    })
  }

  async close(): Promise<void> {
    this.closed = true
    this.claudeStallGuard.dispose()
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
    return runShieldSessionWithListener({
      request,
      start: () => this.start(),
      listenerOptions: this.listenerOptions,
      connectionsDeps: this.connectionsDepsObj,
      run
    })
  }

  healthCheck(): Promise<ClaudeLeakHealthReport> {
    return this.routing.healthCheck(this.claudeStallGuard.snapshot())
  }
}

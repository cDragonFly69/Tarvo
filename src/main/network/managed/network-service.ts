import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type {
  ClaudeProxyGuardState,
  ClaudeSameIpSwitchAlert,
  ManagedNetworkSettings,
  ManagedNetworkStatus,
  NetworkSource
} from '../../../shared/network/managed-network'
import { activateClaudeAccountOnNetwork, ClaudeAccountIpHistory } from './claude-account-ip-history'
import type { ShieldRequest } from '../../security/shield/shield-launch'
import type { ShieldAccountRoute } from '../../security/shield/shield-types'
import { CaptureEndpointDirectory } from './capture-endpoint-directory'
import type { CaptureChannelKey } from './capture-channels'
import type {
  NetworkCaptureController,
  NetworkCaptureOptions,
  ResolvedHttpRoute
} from './network-capture-controller'
import { ClaudeStrictProxyRule } from './claude-strict-proxy-rule'
import { NetworkMonitor } from './network-monitor'
import { NetworkSettingsStore } from './network-settings-store'
import { finishServiceConnection } from './network-service-connections'
import {
  ManagedConnectionTrafficRecorder,
  type ManagedConnectionTrafficObserver
} from './network-connection-traffic'
import type { ManagedConnection } from './network-forwarding'
import { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import {
  withExecutorDownload,
  type ManagedListenerKey,
  type ManagedNetworkSource
} from './network-listeners'
import {
  closeNetworkServiceListeners,
  openNetworkService,
  runShieldSessionWithListener,
  saveManagedNetworkServiceSettings,
  switchManagedClaudeProxyToSystem
} from './network-service-lifecycle'
import type { DisconnectExternalOptions } from './network-lifecycle-guard'
import {
  createNetworkServiceCore,
  type NetworkServiceStallGuardOverrides
} from './claude-proxy-stall-guard-factory'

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
  readonly protectionActive: boolean
  private activeSettings: ManagedNetworkSettings
  readonly capture: NetworkCaptureController
  private readonly listeners = new Map<ManagedListenerKey, Server>()
  private readonly directory = new CaptureEndpointDirectory()
  private readonly sockets = new Set<Duplex>()
  private readonly active = new Map<string, ManagedConnection>()
  private closed = false
  private ready = false
  private startup?: Promise<void>
  private readonly connectionTraffic = new ManagedConnectionTrafficRecorder()
  private readonly httpKeepAlivePool = new ManagedHttpKeepAlivePool()
  private readonly core: ReturnType<typeof createNetworkServiceCore>
  private readonly claudeStallGuard: ReturnType<typeof createNetworkServiceCore>['claudeStallGuard']
  readonly accountIpHistory: ClaudeAccountIpHistory
  readonly claudeStrictProxy: ClaudeStrictProxyRule

  constructor(settingsPath: string, options: NetworkServiceOptions = {}) {
    this.settings = new NetworkSettingsStore(settingsPath)
    this.settings.loadBeforeReady()
    this.activeSettings = this.settings.snapshot().settings
    this.protectionActive = this.activeSettings.strictProxy
    this.accountIpHistory = ClaudeAccountIpHistory.forSettingsPath(settingsPath)
    this.connectionTraffic.setObserver(options.onConnectionTraffic)
    this.claudeStrictProxy = new ClaudeStrictProxyRule(this.settings, this, () =>
      this.claudeStallGuard.onProxyConfigChanged()
    )
    this.core = createNetworkServiceCore({
      options,
      directory: this.directory,
      monitor: this.monitor,
      active: this.active,
      listeners: this.listeners,
      connectionTraffic: this.connectionTraffic,
      httpKeepAlivePool: this.httpKeepAlivePool,
      getSettings: () => this.activeSettings,
      isStrictProxyMissing: () => this.claudeStrictProxy.missing,
      isReady: () => this.ready,
      isClosed: () => this.closed,
      trackSocket: (socket) => {
        this.sockets.add(socket)
        socket.once('close', () => this.sockets.delete(socket))
      }
    })
    this.capture = this.core.capture
    this.claudeStallGuard = this.core.claudeStallGuard
    this.claudeStallGuard.enforceStrictProxy()
  }

  async start(): Promise<void> {
    if (this.closed) {
      throw new Error('The managed network proxy cannot be started.')
    }
    if (this.ready) {
      return
    }
    this.startup ??= openNetworkService({
      directory: this.directory,
      listenerOptions: this.core.listenerOptions,
      onReady: () => (this.ready = true),
      isAutoClaude: this.activeSettings.claudeProxy.mode === 'auto',
      refreshAutoClaudeProxy: () => this.core.routing.refreshAutoClaudeProxy(),
      onOpenFailed: () => this.closeListeners()
    }).finally(() => (this.startup = undefined))
    await this.startup
    await this.settings.saveClaudeRequirement()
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
    return this.core.routing.isStrictSource(source)
      ? this.core.routing.resolveStrictUrlRoute(source, url)
      : this.capture.resolveUrlRoute(url)
  }

  setConnectionTrafficObserver(observer: ManagedConnectionTrafficObserver | undefined): void {
    this.connectionTraffic.setObserver(observer)
  }

  get strictRoutingActive(): boolean {
    return this.activeSettings.strictProxy
  }
  get claudeProxyMode(): ManagedNetworkSettings['claudeProxy']['mode'] {
    return this.core.routing.effectiveSettings().claudeProxy.mode
  }
  get claudeProcessGuard(): boolean {
    return this.activeSettings.claudeProcessGuard
  }
  get claudeTelemetryBlock(): boolean {
    return this.activeSettings.claudeTelemetryBlock
  }
  get isSuspended(): boolean {
    return this.core.lifecycleGate.isSuspended
  }
  async withExecutorDownload<T>(onDownload: () => void, run: (endpoint: string) => Promise<T>) {
    await this.start()
    return withExecutorDownload(this.core.listenerOptions, onDownload, run)
  }
  disconnectExternalConnections(reasonCode: string, options?: DisconnectExternalOptions): number {
    return this.core.lifecycleGate.disconnectExternal(reasonCode, options)
  }
  disconnectClaudeConnections(reasonCode = 'CLAUDE_ACCOUNT_SWITCHED'): number {
    return this.core.lifecycleGate.disconnectClaude(reasonCode)
  }
  handleSystemSuspend(): number {
    this.claudeStallGuard.handleSystemSuspend()
    return this.core.lifecycleGate.handleSuspend()
  }
  handleSystemResume(reverifyEgress?: () => Promise<unknown>): Promise<void> {
    return this.core.lifecycleGate.handleResume(async () => {
      await Promise.all([
        this.claudeStallGuard.handleSystemResume(),
        reverifyEgress?.().catch(() => undefined)
      ])
    })
  }
  snapshot() {
    for (const connection of this.active.values()) {
      connection.countBytes?.()
    }
    return this.monitor.snapshot()
  }
  settingsSnapshot(): ManagedNetworkStatus {
    return {
      ...this.settings.snapshot(),
      protectionActive: this.protectionActive,
      claudeRequiresStrictProxy: this.claudeStrictProxy.required
    }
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
  trustClaudeProxyEgress(): Promise<ClaudeProxyGuardState> {
    return this.claudeStallGuard.trustCurrentEgress()
  }
  switchClaudeProxyToSystem(suggestedUrl?: string): Promise<ClaudeProxyGuardState> {
    return switchManagedClaudeProxyToSystem({
      suggestedUrl,
      settings: this.settings,
      routing: this.core.routing,
      claudeStallGuard: this.claudeStallGuard,
      saveSettings: (raw) => this.saveSettings(raw)
    })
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
      finish: (c, err) => finishServiceConnection(this.core.connectionsDeps, c, err),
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
    await this.startup?.catch(() => {})
    await Promise.all([this.closeListeners(), this.accountIpHistory.flush()])
  }
  private async closeListeners(): Promise<void> {
    this.ready = false
    this.httpKeepAlivePool.clear()
    await closeNetworkServiceListeners({
      directory: this.directory,
      listenerOptions: this.core.listenerOptions,
      capture: this.capture,
      active: this.active,
      monitor: this.monitor,
      sockets: this.sockets as Set<NodeJS.ReadWriteStream & { destroy: () => void }>
    })
  }
  proxyFor(source: NetworkSource, host: string, account?: ShieldAccountRoute): string | undefined {
    return this.core.routing.proxyFor(source, host, account)
  }
  withShieldSession<T>(request: ShieldRequest, run: () => Promise<T>) {
    return runShieldSessionWithListener({
      request,
      start: () => this.start(),
      listenerOptions: this.core.listenerOptions,
      connectionsDeps: this.core.connectionsDeps,
      run
    })
  }
  healthCheck(controllerSecret?: string) {
    return this.core.routing.healthCheck(
      this.claudeStallGuard.snapshot(),
      this.claudeStallGuard.getHealthSignals(),
      controllerSecret
    )
  }
  setActiveClaudeAccountId(
    accountId: string | null,
    options?: { probeEgress?: (proxyUrl: string) => Promise<{ ip: string | null } | null> }
  ): Promise<ClaudeSameIpSwitchAlert | null> {
    return activateClaudeAccountOnNetwork({
      accountId,
      routing: this.core.routing,
      start: () => this.start(),
      history: this.accountIpHistory,
      probeEgress: options?.probeEgress
    })
  }
}

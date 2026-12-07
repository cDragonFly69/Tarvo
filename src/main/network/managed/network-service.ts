/* oxlint-disable max-lines -- Keep managed network service cohesive across proxy lifecycle. */
import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import {
  managedNetworkStateSchema,
  type ClaudeLeakHealthReport,
  type ManagedNetworkSettings,
  type ManagedNetworkStatus,
  type NetworkSource
} from '../../../shared/network/managed-network'
import { checkNetworkServiceClaudeHealth } from './claude-leak-health'
import { resolveClaudeAutoProxy } from './system-proxy-probe'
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
  privateLanHost,
  safeNetworkError,
  validateNetworkSettings
} from './network-policy'

export type { ManagedNetworkSource }
export class NetworkService {
  readonly monitor = new NetworkMonitor()
  private readonly settings: NetworkSettingsStore
  private activeSettings: ManagedNetworkSettings
  private readonly listeners = new Map<ManagedNetworkSource, Server>()
  private readonly endpoints = new Map<ManagedNetworkSource, string>()
  private readonly sockets = new Set<Duplex>()
  private readonly active = new Map<string, ManagedConnection>()
  private cachedAutoClaudeProxy: string | null = null
  private closed = false
  private ready = false
  private startup?: Promise<void>
  private readonly forwarding: NetworkForwarding = {
    begin: (...args) => this.begin(...args),
    connect: (connection) => this.connect(connection),
    finish: (connection, error) => this.finish(connection, error)
  }

  constructor(settingsPath: string) {
    this.settings = new NetworkSettingsStore(settingsPath)
    this.settings.loadBeforeReady()
    this.activeSettings = this.settings.snapshot().settings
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
        void this.refreshAutoClaudeProxy()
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

  async saveSettings(raw: unknown): Promise<ManagedNetworkStatus> {
    const input = managedNetworkStateSchema.parse(raw)
    const candidate = validateNetworkSettings(input.settings)
    if (
      candidate.strictProxy === this.protectionActive &&
      candidate.claudeProxy.mode !== 'inherit'
    ) {
      await this.start()
    }
    if (
      [candidate.proxyUrl, candidate.claudeProxy.url].some((u) =>
        ownsManagedEndpoint(this.endpoints.values(), u)
      )
    ) {
      throw new Error('The upstream proxy cannot be a Tavro monitoring port.')
    }
    const { settings } = await this.settings.save({ revision: input.revision, settings: candidate })
    // Chromium's resolver switches are immutable once the process is ready.
    if (settings.strictProxy !== this.protectionActive) {
      return this.settingsSnapshot()
    }
    const previous = this.activeSettings
    this.activeSettings = settings
    for (const connection of this.active.values()) {
      const { source, host } = connection.entry
      const blocked = hostMatches(host, settings.blockedHosts)
      const routeChanged =
        source === 'claude'
          ? previous.claudeProxy.mode !== settings.claudeProxy.mode ||
            previous.claudeProxy.url !== settings.claudeProxy.url
          : previous.proxyUrl !== settings.proxyUrl
      if (!blocked && (!routeChanged || loopbackHost(host))) {
        continue
      }
      if (blocked) {
        connection.entry.route = 'blocked'
      }
      connection.abort.abort()
      this.finish(connection, blocked ? undefined : { code: 'NETWORK_POLICY_CHANGED' })
      connection.client.destroy()
      connection.upstream?.destroy()
    }
    return this.settingsSnapshot()
  }

  async close(): Promise<void> {
    this.closed = true
    // A listener still binding must be settled before its handle can be retired.
    await this.startup?.catch(() => {})
    await this.closeListeners()
  }

  private async closeListeners(): Promise<void> {
    this.ready = false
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
    const settings = this.activeSettings
    if (
      !this.ready ||
      this.closed ||
      (source === 'claude' ? settings.claudeProxy.mode === 'inherit' : !settings.strictProxy)
    ) {
      throw new Error('This managed proxy route is disabled.')
    }
    if (loopbackHost(host)) {
      return undefined
    }
    // mode=proxy 表示用户明确指定了代理地址，就该让全部流量走它。
    // 私有网段原本是豁免的（避免把局域网流量绕去代理），但有些网关——
    // 比如经代理或 VPN 才能到达的局域网模型服务——直连根本不通，
    // 豁免会把它们掐死。所以只在 auto（自动探测系统代理）时才豁免内网。
    if (source === 'claude' && privateLanHost(host) && settings.claudeProxy.mode !== 'proxy') {
      return undefined
    }
    // Strict requests never consult PAC, NO_PROXY, direct rules or DNS for their upstream.
    if (source === 'claude') {
      if (settings.claudeProxy.mode === 'proxy') {
        return settings.claudeProxy.url
      }
      if (settings.claudeProxy.mode === 'auto') {
        const autoUrl = settings.claudeProxy.url || this.cachedAutoClaudeProxy
        if (!autoUrl) {
          throw Object.assign(new Error('Claude leak protection requires an upstream proxy.'), {
            code: 'NO_UPSTREAM_PROXY'
          })
        }
        return autoUrl
      }
      return undefined
    }
    return settings.proxyUrl
  }

  private async refreshAutoClaudeProxy() {
    const resolved = await resolveClaudeAutoProxy({
      manualUrl: this.activeSettings.claudeProxy.url,
      cachedUrl: this.cachedAutoClaudeProxy,
      ownsEndpoint: (url) => ownsManagedEndpoint(this.endpoints.values(), url)
    })
    this.cachedAutoClaudeProxy = resolved.nextCached
    return resolved
  }

  healthCheck(): Promise<ClaudeLeakHealthReport> {
    return checkNetworkServiceClaudeHealth({
      settings: this.activeSettings,
      protectionActive: this.protectionActive,
      refreshAuto: () => this.refreshAutoClaudeProxy()
    })
  }

  private begin(
    source: NetworkSource,
    host: string,
    port: number,
    protocol: string,
    client: Duplex
  ): ManagedConnection {
    if (
      !host ||
      host.length > 253 ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      /[\s\\/@?#]/.test(host)
    ) {
      throw new Error('Invalid connection target.')
    }
    if (
      [...this.endpoints.values()].some(
        (u) => loopbackHost(host) && Number(new URL(u).port) === port
      )
    ) {
      throw new Error('Proxy loop refused.')
    }
    const entry = this.monitor.start(source, { host: normalizeHost(host), port, protocol })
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
    const needsAuto =
      entry.source === 'claude' &&
      this.activeSettings.claudeProxy.mode === 'auto' &&
      !this.activeSettings.claudeProxy.url &&
      !loopbackHost(entry.host) &&
      !privateLanHost(entry.host)
    if (needsAuto) {
      await this.refreshAutoClaudeProxy()
    }
    const proxy = this.proxyFor(entry.source, entry.host)
    if (this.closed || active.abort.signal.aborted || active.client.destroyed) {
      throw new Error('Connection cancelled.')
    }
    if (proxy && ownsManagedEndpoint(this.endpoints.values(), proxy)) {
      throw new Error('Proxy loop refused.')
    }
    entry.route = proxy ? 'proxy' : 'direct'
    entry.routeEvidence = 'connection'
    if (proxy) {
      entry.proxyEndpoint = new URL(proxy).origin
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

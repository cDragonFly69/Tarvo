import type { NetworkEntry } from '../../../shared/network/managed-network'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../../browser/network/execution-routes/browser-network-proxy-settings-source'
import {
  readMacosSystemProxyEnvironment,
  type MacosSystemProxyEnvironment
} from '../macos-system-proxy-environment'
import type { CaptureChannelKey } from './capture-channels'
import {
  resolveCaptureRoute,
  selectCaptureUpstreamPolicy,
  type CaptureRoute,
  type CaptureUpstreamPolicy
} from './capture-route'
import { ProcessOwnerLookup } from './connection-process-owner'
import { normalizeHost } from './network-policy'

export type NetworkCaptureOptions = {
  proxySettings?: () => NetworkProxySettings | null
  env?: Record<string, string | undefined>
  systemProxy?: () => Promise<MacosSystemProxyEnvironment>
  attributeOwners?: boolean
  onProxyConfigChanged?: () => void
}

export type ResolvedHttpRoute = {
  kind: 'direct' | 'proxy' | 'unresolved'
  endpoint?: string
}

const SYSTEM_PROXY_CACHE_MS = 5000
const OWNER_ATTRIBUTION_DELAY_MS = 150

export class NetworkCaptureController {
  private readonly proxySettings: () => NetworkProxySettings | null
  private readonly env: Record<string, string | undefined>
  private readonly systemProxy: () => Promise<MacosSystemProxyEnvironment>
  private readonly attributeOwners: boolean
  private readonly onProxyConfigChanged?: () => void
  private readonly pendingOwners = new Map<CaptureChannelKey, Map<number, Set<NetworkEntry>>>()
  private readonly proxyPorts = new Map<CaptureChannelKey, number>()
  private readonly ownerLookup = new ProcessOwnerLookup()
  private ownerTimer: ReturnType<typeof setTimeout> | undefined
  private systemProxyCache?: { at: number; result: MacosSystemProxyEnvironment }
  private lastProxySettingsFingerprint?: string
  private lastSystemProxyFingerprint?: string

  constructor(options: NetworkCaptureOptions = {}) {
    this.proxySettings = options.proxySettings ?? readNetworkProxySettings
    this.env = options.env ?? process.env
    this.systemProxy = options.systemProxy ?? readMacosSystemProxyEnvironment
    this.attributeOwners = options.attributeOwners ?? true
    this.onProxyConfigChanged = options.onProxyConfigChanged
  }

  private readProxySettings(): NetworkProxySettings | null {
    const settings = this.proxySettings()
    const fingerprint = JSON.stringify(settings)
    if (
      this.lastProxySettingsFingerprint !== undefined &&
      this.lastProxySettingsFingerprint !== fingerprint
    ) {
      this.onProxyConfigChanged?.()
    }
    this.lastProxySettingsFingerprint = fingerprint
    return settings
  }

  /** Synchronous guard for child environments before any connection is made. */
  policySupportedSync(): boolean {
    return (
      selectCaptureUpstreamPolicy({
        proxySettings: this.readProxySettings(),
        env: this.env
      }).kind !== 'unsupported'
    )
  }

  async upstreamPolicies(): Promise<{
    http: CaptureUpstreamPolicy
    https: CaptureUpstreamPolicy
  }> {
    const systemProxy = await this.readSystemProxy()
    const base = { proxySettings: this.readProxySettings(), env: this.env, systemProxy }
    return {
      http: selectCaptureUpstreamPolicy({ ...base, targetProtocol: 'http' }),
      https: selectCaptureUpstreamPolicy({ ...base, targetProtocol: 'https' })
    }
  }

  async routingSupported(): Promise<boolean> {
    const settings = this.readProxySettings()
    if (settings?.httpProxyUrl?.trim()) {
      return (
        selectCaptureUpstreamPolicy({
          proxySettings: settings,
          env: this.env
        }).kind !== 'unsupported'
      )
    }
    const systemProxy = await this.readSystemProxy()
    if (systemProxy.kind === 'unsupported' || systemProxy.kind === 'unavailable') {
      return false
    }
    return (
      selectCaptureUpstreamPolicy({
        proxySettings: null,
        env: this.env,
        systemProxy,
        targetProtocol: 'https'
      }).kind !== 'unsupported'
    )
  }

  async route(host: string, port: number, targetProtocol: 'http' | 'https'): Promise<CaptureRoute> {
    return resolveCaptureRoute({
      host,
      port,
      targetProtocol,
      proxySettings: this.readProxySettings(),
      env: this.env,
      systemProxy: await this.readSystemProxy()
    })
  }

  async resolveUrlRoute(url: string): Promise<ResolvedHttpRoute> {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return { kind: 'unresolved' }
    }
    const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80))
    const route = await this.route(
      normalizeHost(parsed.hostname),
      port,
      parsed.protocol === 'http:' ? 'http' : 'https'
    )
    return route.route === 'proxy'
      ? { kind: 'proxy', endpoint: route.proxyEndpoint }
      : { kind: 'direct' }
  }

  queueOwnerAttribution(
    channelKey: CaptureChannelKey,
    entry: NetworkEntry,
    proxyPort: number | undefined,
    clientPort: number | undefined
  ): void {
    if (
      !this.attributeOwners ||
      !Number.isInteger(proxyPort) ||
      !Number.isInteger(clientPort) ||
      !proxyPort ||
      !clientPort
    ) {
      return
    }
    this.proxyPorts.set(channelKey, proxyPort)
    let byPort = this.pendingOwners.get(channelKey)
    if (!byPort) {
      byPort = new Map()
      this.pendingOwners.set(channelKey, byPort)
    }
    const entries = byPort.get(clientPort) ?? new Set<NetworkEntry>()
    entries.add(entry)
    byPort.set(clientPort, entries)
    this.ownerTimer ??= setTimeout(() => {
      this.ownerTimer = undefined
      void this.attributePendingOwners()
    }, OWNER_ATTRIBUTION_DELAY_MS)
    this.ownerTimer.unref?.()
  }

  close(): void {
    if (this.ownerTimer) {
      clearTimeout(this.ownerTimer)
      this.ownerTimer = undefined
    }
    this.pendingOwners.clear()
    this.proxyPorts.clear()
  }

  private async readSystemProxy(): Promise<MacosSystemProxyEnvironment> {
    const now = Date.now()
    if (this.systemProxyCache && now - this.systemProxyCache.at < SYSTEM_PROXY_CACHE_MS) {
      return this.systemProxyCache.result
    }
    let result: MacosSystemProxyEnvironment
    try {
      result = await this.systemProxy()
    } catch {
      result = { kind: 'unavailable', reason: 'read-failed' }
    }
    this.systemProxyCache = { at: now, result }
    const fingerprint = JSON.stringify(result)
    if (
      this.lastSystemProxyFingerprint !== undefined &&
      this.lastSystemProxyFingerprint !== fingerprint
    ) {
      this.onProxyConfigChanged?.()
    }
    this.lastSystemProxyFingerprint = fingerprint
    return result
  }

  private async attributePendingOwners(): Promise<void> {
    const pending = new Map(this.pendingOwners)
    this.pendingOwners.clear()
    for (const [channelKey, byPort] of pending) {
      const ports = [...byPort.keys()]
      if (ports.length === 0) {
        continue
      }
      const proxyPort = this.proxyPorts.get(channelKey)
      if (!proxyPort) {
        continue
      }
      const names = await this.ownerLookup.lookup(proxyPort, ports)
      for (const [port, entries] of byPort) {
        const name = names.get(port)
        if (!name) {
          continue
        }
        for (const entry of entries) {
          if (!entry.processName) {
            entry.processName = name
          }
        }
      }
    }
  }
}

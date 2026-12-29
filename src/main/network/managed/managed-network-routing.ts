import type {
  ClaudeLeakHealthReport,
  ClaudeProxyGuardState,
  ManagedNetworkSettings,
  NetworkSource
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import { resolveShieldRoute } from '../../security/shield/shield-launch'
import type { ShieldAccountRoute } from '../../security/shield/shield-types'
import { checkNetworkServiceClaudeHealth } from './claude-leak-health'
import type { ResolvedHttpRoute, NetworkCaptureController } from './network-capture-controller'
import type { TrackedNetworkEntry } from './network-monitor'
import { loopbackHost, normalizeHost, privateLanHost } from './network-policy'
import { ownsManagedEndpoint } from './network-listeners'
import { resolveClaudeAutoProxy } from './system-proxy-probe'

export class ManagedNetworkRouting {
  private cachedAutoClaudeProxy: string | null = null

  constructor(
    private readonly getSettings: () => ManagedNetworkSettings,
    private readonly isReady: () => boolean,
    private readonly isClosed: () => boolean,
    private readonly endpoints: () => Iterable<string>,
    private readonly onRouteChanged?: () => void
  ) {}

  async connectionRoute(
    entry: TrackedNetworkEntry,
    capture: NetworkCaptureController,
    pinnedProxy?: string
  ): Promise<{ proxy?: string; proxyEndpoint?: string }> {
    if (pinnedProxy) {
      return { proxy: pinnedProxy, proxyEndpoint: new URL(pinnedProxy).origin }
    }
    if (this.isStrictSource(entry.source)) {
      if (entry.source === 'claude') {
        await this.prepareClaudeAutoRoute(entry.host)
      }
      const proxy = this.proxyFor(entry.source, entry.host)
      return proxy ? { proxy, proxyEndpoint: new URL(proxy).origin } : {}
    }
    const route = await capture.route(
      entry.host,
      Number(entry.port),
      entry.protocol === 'HTTP' ? 'http' : 'https'
    )
    return route.route === 'proxy'
      ? { proxy: route.proxyUrl, proxyEndpoint: route.proxyEndpoint }
      : {}
  }

  isStrictSource(source: NetworkSource): boolean {
    const settings = this.getSettings()
    return source === 'claude' ? settings.claudeProxy.mode !== 'inherit' : settings.strictProxy
  }

  proxyFor(source: NetworkSource, host: string, account?: ShieldAccountRoute): string | undefined {
    const settings = this.getSettings()
    if (!this.isReady() || this.isClosed()) {
      if (account || settings.strictProxy || this.isStrictSource(source)) {
        throw new TavroShieldBlockedError(
          'SHIELD_PROXY_UNREACHABLE',
          '强制代理通道尚未就绪，已拦截直连以保护真实 IP。'
        )
      }
      throw new Error('This managed proxy route is disabled.')
    }
    if (account) {
      return resolveShieldRoute(account).upstream
    }
    if (!this.isStrictSource(source)) {
      throw new Error('This managed proxy route is disabled.')
    }
    const claude = source === 'claude' ? settings.claudeProxy : undefined
    if (!settings.strictProxy && claude?.mode === 'direct') {
      return undefined
    }
    if (
      !settings.strictProxy &&
      claude?.mode === 'auto' &&
      (loopbackHost(host) || privateLanHost(host))
    ) {
      return undefined
    }
    const upstream = claude
      ? claude.url ||
        (claude.mode === 'auto' ? this.cachedAutoClaudeProxy : null) ||
        (settings.strictProxy ? settings.proxyUrl : null)
      : settings.proxyUrl
    if (!upstream?.trim() || claude?.mode === 'direct') {
      throw new TavroShieldBlockedError(
        'SHIELD_NO_PROXY_CONFIGURED',
        '已开启强制固定代理，但当前没有可用上游代理，已拦截直连以保护真实 IP。'
      )
    }
    return loopbackHost(host) ? undefined : upstream
  }

  async prepareClaudeAutoRoute(host: string): Promise<void> {
    const settings = this.getSettings()
    if (
      settings.claudeProxy.mode === 'auto' &&
      !settings.claudeProxy.url &&
      !loopbackHost(host) &&
      !privateLanHost(host)
    ) {
      await this.refreshAutoClaudeProxy()
    }
  }

  seedAutoClaudeProxy(url: string | null): void {
    const trimmed = url?.trim() || null
    if (trimmed && !ownsManagedEndpoint(this.endpoints(), trimmed)) {
      this.cachedAutoClaudeProxy = trimmed
    }
  }

  async refreshAutoClaudeProxy() {
    const resolved = await resolveClaudeAutoProxy({
      manualUrl: this.getSettings().claudeProxy.url,
      cachedUrl: this.cachedAutoClaudeProxy,
      ownsEndpoint: (url) => ownsManagedEndpoint(this.endpoints(), url)
    })
    const previous = this.cachedAutoClaudeProxy
    this.cachedAutoClaudeProxy = resolved.nextCached
    const current = this.getSettings().claudeProxy
    if (previous !== this.cachedAutoClaudeProxy && current.mode === 'auto' && !current.url) {
      this.onRouteChanged?.()
    }
    return resolved
  }

  healthCheck(proxyGuard?: ClaudeProxyGuardState): Promise<ClaudeLeakHealthReport> {
    const settings = this.getSettings()
    return checkNetworkServiceClaudeHealth({
      settings,
      protectionActive: settings.strictProxy,
      proxyGuard,
      refreshAuto: () => this.refreshAutoClaudeProxy()
    })
  }

  async resolveStrictUrlRoute(source: NetworkSource, url: string): Promise<ResolvedHttpRoute> {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return { kind: 'unresolved' }
    }
    const host = normalizeHost(parsed.hostname)
    try {
      if (source === 'claude') {
        await this.prepareClaudeAutoRoute(host)
      }
      const proxy = this.proxyFor(source, host)
      return proxy ? { kind: 'proxy', endpoint: new URL(proxy).origin } : { kind: 'direct' }
    } catch {
      return { kind: 'unresolved' }
    }
  }
}

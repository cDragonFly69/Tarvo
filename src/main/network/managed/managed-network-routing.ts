import type {
  ClaudeLeakHealthReport,
  ManagedNetworkSettings,
  NetworkSource
} from '../../../shared/network/managed-network'
import { checkNetworkServiceClaudeHealth } from './claude-leak-health'
import type { ResolvedHttpRoute } from './network-capture-controller'
import { loopbackHost, normalizeHost, privateLanHost } from './network-policy'
import { ownsManagedEndpoint } from './network-listeners'
import { resolveClaudeAutoProxy } from './system-proxy-probe'

export class ManagedNetworkRouting {
  private cachedAutoClaudeProxy: string | null = null

  constructor(
    private readonly getSettings: () => ManagedNetworkSettings,
    private readonly isReady: () => boolean,
    private readonly isClosed: () => boolean,
    private readonly endpoints: () => Iterable<string>
  ) {}

  isStrictSource(source: NetworkSource): boolean {
    const settings = this.getSettings()
    return source === 'claude' ? settings.claudeProxy.mode !== 'inherit' : settings.strictProxy
  }

  proxyFor(source: NetworkSource, host: string): string | undefined {
    const settings = this.getSettings()
    if (
      !this.isReady() ||
      this.isClosed() ||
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

  async refreshAutoClaudeProxy() {
    const resolved = await resolveClaudeAutoProxy({
      manualUrl: this.getSettings().claudeProxy.url,
      cachedUrl: this.cachedAutoClaudeProxy,
      ownsEndpoint: (url) => ownsManagedEndpoint(this.endpoints(), url)
    })
    this.cachedAutoClaudeProxy = resolved.nextCached
    return resolved
  }

  healthCheck(): Promise<ClaudeLeakHealthReport> {
    const settings = this.getSettings()
    return checkNetworkServiceClaudeHealth({
      settings,
      protectionActive: settings.strictProxy,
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

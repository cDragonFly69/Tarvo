import type {
  ClaudeLeakHealthReport,
  ClaudeProxyGuardState,
  ManagedNetworkSettings,
  NetworkSource
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import { checkNetworkServiceClaudeHealth } from './claude-leak-health'
import { sanitizeProxyUrl } from './claude-proxy-blocked-log'
import type { ResolvedHttpRoute, NetworkCaptureController } from './network-capture-controller'
import type { TrackedNetworkEntry } from './network-monitor'
import { isProtectedClaudeHost } from './claude-proxy-liveness-probe'
import { loopbackHost, normalizeHost, privateLanHost } from './network-policy'
import { ownsManagedEndpoint } from './network-listeners'
import { resolveClaudeAutoProxy } from './system-proxy-probe'

/** Whether any Claude account leaves through a proxy of its own. Requests are routed by the selected
 *  account, so only then does switching accounts move the exit under other chats' connections. */
export function claudeAccountsHaveOwnExits(
  settings: Pick<ManagedNetworkSettings, 'claudeAccountProxies'> | undefined
): boolean {
  return Object.values(settings?.claudeAccountProxies ?? {}).some(
    (entry) => entry.enabled !== false && Boolean(entry.proxyUrl?.trim())
  )
}

export class ManagedNetworkRouting {
  private cachedAutoClaudeProxy: string | null = null
  private activeClaudeAccountId: string | null = null

  constructor(
    private readonly getSettings: () => ManagedNetworkSettings,
    private readonly isReady: () => boolean,
    private readonly isClosed: () => boolean,
    private readonly endpoints: () => Iterable<string>,
    private readonly onRouteChanged?: () => void
  ) {}

  setActiveClaudeAccountId(accountId: string | null): void {
    const trimmed = accountId?.trim() || null
    if (this.activeClaudeAccountId === trimmed) {
      return
    }
    const before = JSON.stringify(this.activeAccountProxy())
    this.activeClaudeAccountId = trimmed
    // Accounts on one exit keep their connections: a running chat stays on its own account.
    if (JSON.stringify(this.activeAccountProxy()) !== before) {
      this.onRouteChanged?.()
    }
  }

  getActiveClaudeAccountId(): string | null {
    return this.activeClaudeAccountId
  }

  private resolveAccountProxyConfig(
    settings: ManagedNetworkSettings,
    accountId: string | null = this.activeClaudeAccountId
  ): { proxyUrl?: string; upstreamProxyUrl?: string } | null {
    if (!accountId) {
      return null
    }
    const entry = settings.claudeAccountProxies?.[accountId]
    if (!entry || entry.enabled === false) {
      return null
    }
    const proxyUrl = entry.proxyUrl?.trim() || undefined
    const upstreamProxyUrl = entry.upstreamProxyUrl?.trim() || undefined
    if (!proxyUrl) {
      return null
    }
    return { proxyUrl, upstreamProxyUrl }
  }

  async connectionRoute(
    entry: TrackedNetworkEntry,
    capture: NetworkCaptureController
  ): Promise<{ proxy?: string; upstreamProxy?: string; proxyEndpoint?: string }> {
    const source = isProtectedClaudeHost(this.effectiveSettings(), entry.source, entry.host)
      ? 'claude'
      : entry.source
    if (this.isStrictSource(source)) {
      if (source === 'claude') {
        await this.prepareClaudeAutoRoute(entry.host)
        const accountRoute = this.claudeRouteFor(entry.host)
        const effective = accountRoute.proxy
        return {
          ...accountRoute,
          ...(effective ? { proxyEndpoint: sanitizeProxyUrl(effective) ?? undefined } : {})
        }
      }
      const proxy = this.proxyFor(source, entry.host)
      return proxy ? { proxy, proxyEndpoint: sanitizeProxyUrl(proxy) ?? new URL(proxy).origin } : {}
    }
    const route = await capture.route(
      entry.host,
      Number(entry.port),
      entry.protocol === 'HTTP' ? 'http' : 'https'
    )
    return route.route === 'proxy'
      ? {
          proxy: route.proxyUrl,
          proxyEndpoint: sanitizeProxyUrl(route.proxyUrl) ?? route.proxyEndpoint
        }
      : {}
  }

  activeAccountProxy() {
    return this.resolveAccountProxyConfig(this.getSettings())
  }

  effectiveSettings(): ManagedNetworkSettings {
    const settings = this.getSettings()
    const proxy = this.activeAccountProxy()
    return proxy?.proxyUrl
      ? { ...settings, claudeProxy: { mode: 'proxy', url: proxy.proxyUrl } }
      : settings
  }

  isStrictSource(source: NetworkSource): boolean {
    const settings = this.getSettings()
    return source === 'claude'
      ? settings.strictProxy || this.effectiveSettings().claudeProxy.mode !== 'inherit'
      : settings.strictProxy
  }

  claudeRouteFor(host: string): { proxy?: string; upstreamProxy?: string } {
    const proxy = this.proxyFor('claude', host)
    if (!proxy) {
      return {}
    }
    const upstreamProxy = this.activeAccountProxy()?.upstreamProxyUrl
    return upstreamProxy ? { proxy, upstreamProxy } : { proxy }
  }

  proxyFor(source: NetworkSource, host: string): string | undefined {
    const settings = this.getSettings()
    if (!this.isReady() || this.isClosed()) {
      if (settings.strictProxy || this.isStrictSource(source)) {
        throw new TavroShieldBlockedError(
          'SHIELD_PROXY_UNREACHABLE',
          '强制代理通道尚未就绪，已拦截直连以保护真实 IP。'
        )
      }
      throw new Error('This managed proxy route is disabled.')
    }
    if (!this.isStrictSource(source)) {
      throw new Error('This managed proxy route is disabled.')
    }
    const claude = source === 'claude' ? this.effectiveSettings().claudeProxy : undefined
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
      !this.resolveAccountProxyConfig(settings)?.proxyUrl &&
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

  healthCheck(
    proxyGuard?: ClaudeProxyGuardState,
    signals?: { serverTimeMs: number | null; datacenter: boolean },
    controllerSecret?: string
  ): Promise<ClaudeLeakHealthReport> {
    const settings = this.effectiveSettings()
    return checkNetworkServiceClaudeHealth({
      settings,
      protectionActive: settings.strictProxy,
      proxyGuard,
      ...signals,
      controllerSecret,
      firstHop: this.activeAccountProxy()?.upstreamProxyUrl,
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

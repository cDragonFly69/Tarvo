/**
 * 代理路由快照：Muyu 用 `f.kt()` 描述"这台机器的流量从哪儿出去"，面板据此显示
 * 手动代理 / 系统代理 / 本机代理 / VPN 隧道 / 未找到代理。
 * Tavro 侧由托管网络、系统代理与本机代理端口探测合成同一形状。
 */
import type { MuyuEnvironmentRoute } from '../../../shared/muyu/environment-check/environment-check-types'
import {
  getManagedNetwork,
  isManagedNetworkProtectionActive
} from '../../network/managed/network-desktop'
import { detectSystemHttpProxy } from '../../network/managed/system-proxy-probe'
import { resolveRouteForEnvironmentCheck } from './http'
import { detectLocalHttpProxy, isLoopbackProxyUrl } from './local-proxy-detect'

function sameOrigin(a: string, b: string): boolean {
  try {
    const left = new URL(a)
    const right = new URL(b)
    return left.protocol === right.protocol && left.host === right.host
  } catch {
    return a.trim() === b.trim()
  }
}

/** 代理地址落在本机回环 → 本机代理；与系统代理一致 → 系统代理；其余算手动代理。 */
function classify(
  proxyUrl: string,
  takeover: boolean,
  systemProxy: string | null
): MuyuEnvironmentRoute {
  if (isLoopbackProxyUrl(proxyUrl)) {
    return { kind: 'local-proxy', proxyUrl, takeover }
  }
  if (systemProxy && sameOrigin(proxyUrl, systemProxy)) {
    return { kind: 'system-proxy', proxyUrl, takeover }
  }
  return { kind: 'proxy-setting', proxyUrl, takeover }
}

export async function resolveEnvironmentRoute(): Promise<MuyuEnvironmentRoute> {
  let managedProxyUrl: string | null = null
  let strictProxy = false
  try {
    if (isManagedNetworkProtectionActive()) {
      const status = getManagedNetwork().settingsSnapshot()
      strictProxy = status.settings.strictProxy
      managedProxyUrl = status.settings.proxyUrl.trim() || null
      if (!managedProxyUrl) {
        managedProxyUrl = getManagedNetwork().proxyFor('app', 'api.anthropic.com') ?? null
      }
    }
  } catch {
    managedProxyUrl = null
  }
  const systemProxy = await detectSystemHttpProxy()
  if (managedProxyUrl) {
    return classify(managedProxyUrl, strictProxy, systemProxy)
  }
  const applied = await resolveRouteForEnvironmentCheck('https://api.anthropic.com/').catch(
    () => null
  )
  if (applied?.kind === 'proxy' && applied.endpoint) {
    return classify(applied.endpoint, false, systemProxy)
  }
  if (systemProxy) {
    return classify(systemProxy, false, systemProxy)
  }
  const localProxy = await detectLocalHttpProxy()
  if (localProxy) {
    return { kind: 'local-proxy', proxyUrl: localProxy, takeover: false }
  }
  return { kind: 'none', takeover: strictProxy }
}

export function publicRoute(route: MuyuEnvironmentRoute): MuyuEnvironmentRoute {
  const { proxyUrl, ...rest } = route
  if (!proxyUrl) {
    return rest
  }
  try {
    const url = new URL(proxyUrl)
    return url.host ? { ...rest, proxyUrl: `${url.protocol}//${url.host}` } : rest
  } catch {
    return rest
  }
}

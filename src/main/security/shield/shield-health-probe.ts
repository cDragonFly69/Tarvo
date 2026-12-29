import {
  SHIELD_HEALTH_STALE_AFTER_MS,
  type ShieldHealthSnapshot,
  type ShieldNodeTestResult,
  type ShieldSettings
} from '../../../shared/security/shield-types'
import { checkGlobalIpv6, checkSystemDns } from '../../network/managed/claude-leak-health'
import { probeTcpProxyEndpoint } from '../../network/managed/tcp-proxy-probe'
import { probeShieldExit } from './shield-exit-probe'
import { redactShieldText } from './shield-redacted-report'
import { isSeatbeltAvailable } from './shield-seatbelt-profile'
import { buildShieldNodeUrl } from './shield-settings-store'

export async function testShieldProxyNode(
  settings: ShieldSettings,
  nodeId: string
): Promise<ShieldNodeTestResult> {
  const node = settings.nodes.find((n) => n.id === nodeId)
  if (!node) {
    return { ok: false, nodeId, error: '未找到指定代理节点' }
  }
  const url = buildShieldNodeUrl(node)
  const startedAt = Date.now()
  const tcp = await probeTcpProxyEndpoint(url, 1500)
  const latencyMs = Date.now() - startedAt
  if (!tcp.reachable) {
    return { ok: false, nodeId, latencyMs, error: '代理节点 TCP 连接不可达' }
  }
  try {
    const exit = await probeShieldExit(url, undefined, { nodeId, forceRefresh: true })
    return {
      ok: true,
      nodeId,
      latencyMs,
      exitIp: exit.current.ip,
      country: exit.current.country,
      timezone: exit.current.timezone ?? node.timezone
    }
  } catch (error) {
    return {
      ok: false,
      nodeId,
      latencyMs,
      error: redactShieldText(error instanceof Error ? error.message : '出口探测失败')
    }
  }
}

/**
 * Maps low-level failure messages into plain Chinese a non-technical user can act on.
 */
export function toPlainBlockedReason(raw: string | undefined): string {
  const text = (raw ?? '').trim()
  if (!text) {
    return '当前无法访问 AI 服务，请稍后重试'
  }
  const lower = text.toLowerCase()
  if (/timeout|timed out|etimedout|超时|未能完成/.test(lower)) {
    return '访问 AI 服务超时，请检查网络连接后重试'
  }
  if (
    /econnrefused|econnreset|ehostunreach|enetunreach|epipe|socket|proxy unavailable|enoent|eacces|未就绪|不可达/.test(
      lower
    )
  ) {
    return '代理连接暂不可用，请检查代理软件是否已启动后重试'
  }
  if (/407|proxy_http_407|401|403|authentication|unauthorized|credential/.test(lower)) {
    return '代理连接没有通过验证，请检查代理账号密码后重试'
  }
  if (/enotfound|eai_again|dns|resolve/.test(lower)) {
    return '域名解析失败，请检查代理节点后重试'
  }
  if (/[a-z]{3,}/i.test(text)) {
    return '网络出口检查未通过，请稍后重试'
  }
  return text
}

export async function runShieldHealthProbe(
  _userDataDir: string,
  params: {
    settings: ShieldSettings
    agent?: string
    accountKey?: string
    forceRefresh?: boolean
    lastBlockedReason?: string
  }
): Promise<ShieldHealthSnapshot> {
  const { settings, agent, accountKey, forceRefresh } = params
  const binding =
    agent && accountKey
      ? settings.bindings.find((b) => b.agent === agent && b.accountKey === accountKey)
      : undefined
  const node = binding ? settings.nodes.find((n) => n.id === binding.nodeId) : settings.nodes[0]

  const [dns, ipv6] = await Promise.all([
    checkSystemDns({ forceRefresh }),
    Promise.resolve(checkGlobalIpv6())
  ])
  const seatbeltAvailable = isSeatbeltAvailable()
  let killSwitchReady = seatbeltAvailable && settings.killSwitchEnabled
  let exitIp: string | undefined
  let country: string | undefined
  let city: string | undefined
  let isp: string | undefined
  let timezone: string | undefined = node?.timezone
  let hosting: boolean | undefined
  let proxy: boolean | undefined
  let driftDetected = false
  let lastBlockedReason = params.lastBlockedReason

  if (node) {
    const url = buildShieldNodeUrl(node)
    const tcp = await probeTcpProxyEndpoint(url, 1500)
    killSwitchReady = killSwitchReady && tcp.reachable
    if (tcp.reachable) {
      try {
        const previous =
          binding?.trustedExitIp && binding.trustedCountry
            ? {
                ip: binding.trustedExitIp,
                country: binding.trustedCountry,
                asn: 'AS0',
                org: ''
              }
            : undefined
        const probed = await probeShieldExit(url, previous, {
          provider: agent,
          accountId: accountKey,
          nodeId: node.id,
          forceRefresh
        })
        exitIp = probed.current.ip
        country = probed.current.country
        city = probed.current.city
        isp = probed.current.isp
        timezone = probed.current.timezone ?? node.timezone
        hosting = probed.current.hosting
        proxy = probed.current.proxy
        driftDetected = !probed.ok
      } catch (error) {
        lastBlockedReason = toPlainBlockedReason(error instanceof Error ? error.message : undefined)
      }
    } else {
      lastBlockedReason = '代理节点连接不可达，请检查代理是否已启动'
    }
  }

  return {
    probedAt: Date.now(),
    staleAfterMs: SHIELD_HEALTH_STALE_AFTER_MS,
    ...(exitIp ? { exitIp } : {}),
    ...(country ? { country } : {}),
    ...(city ? { city } : {}),
    ...(isp ? { isp } : {}),
    ...(timezone ? { timezone } : {}),
    ...(hosting !== undefined ? { hosting } : {}),
    ...(proxy !== undefined ? { proxy } : {}),
    dnsLeak: node
      ? dns.status === 'error' || (dns.status === 'warn' && !killSwitchReady)
      : dns.status === 'error',
    ipv6Leak: node
      ? ipv6.status === 'error' || (ipv6.status === 'warn' && !killSwitchReady)
      : ipv6.status === 'error',
    seatbeltAvailable,
    killSwitchReady,
    driftDetected,
    ...(lastBlockedReason ? { lastBlockedReason } : {})
  }
}

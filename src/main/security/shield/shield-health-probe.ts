import { ensureVmIdentity, readVmIdentity } from './vm/shield-vm-identity'
import {
  ensureShieldAccountProfileDir,
  resolveShieldAccountProfileDir
} from './shield-account-isolation'
import { SHIELD_PROXY_TIMEOUT_MS } from './shield-kill-switch'
import {
  SHIELD_HEALTH_STALE_AFTER_MS,
  type ShieldHealthSnapshot,
  type ShieldNodeTestResult,
  type ShieldSettings
} from '../../../shared/security/shield-types'
import { checkGlobalIpv6, checkSystemDns } from '../../network/managed/claude-leak-health'
import { probeTcpProxyEndpoint } from '../../network/managed/tcp-proxy-probe'
import { probeShieldExit } from './shield-exit-probe'
import { dockerHost, probeShieldVmRuntime } from './vm/shield-vm-runtime-probe'
import { probeSandboxEgress } from './vm/shield-vm-net-sidecar'
import { withProbeProxyListener } from './vm/shield-vm-egress-probe'
import { buildRouteFromStore } from './shield-session-launch'
import { getManagedNetworkIfConfigured } from '../../network/managed/network-desktop'
import { resolveShieldRoute } from './shield-launch'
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
 * Maps any low-level failure (error codes, transport wording, English-only
 * library messages, the sandbox probe's raw reason) into plain Chinese a
 * non-technical user can act on. The raw text goes only to diagnostics.
 */
export function toPlainBlockedReason(raw: string | undefined): string {
  const text = (raw ?? '').trim()
  if (!text) {
    return '隔离环境内无法访问 AI 服务，请稍后重试'
  }
  const lower = text.toLowerCase()
  if (/timeout|timed out|etimedout|超时|未能完成/.test(lower)) {
    return '隔离环境内访问 AI 服务超时，请检查网络连接后重试'
  }
  if (
    /econnrefused|econnreset|ehostunreach|enetunreach|epipe|socket|gateway interface missing|tun unavailable|namespace mismatch|resolver not read-only|proxy unavailable|sidecar|sing-box|docker|enoent|eacces|未就绪|不可达/.test(
      lower
    )
  ) {
    return '隔离环境暂时无法连接网络，请重启「完全隔离」后重试'
  }
  if (/407|proxy_http_407|401|403|authentication|unauthorized|credential/.test(lower)) {
    return '代理连接没有通过验证，请重新连接受管代理后重试'
  }
  if (/enotfound|eai_again|dns|resolve/.test(lower)) {
    return '域名解析失败，请检查代理节点后重试'
  }
  // Any English/technical wording (error codes, library messages) is never shown verbatim.
  if (/[a-z]{3,}/i.test(text)) {
    return '没有通过隔离环境的出门检查，请稍后重试'
  }
  return text
}

function plainSandboxReason(reason: string | undefined): string {
  const trimmed = (reason ?? '').trim()
  if (trimmed.startsWith('隔离环境') || trimmed === '受管代理服务未就绪') {
    return trimmed
  }
  return toPlainBlockedReason(trimmed)
}

export async function runShieldHealthProbe(
  userDataDir: string,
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

  const [dns, ipv6, vmRuntime] = await Promise.all([
    checkSystemDns({ forceRefresh }),
    Promise.resolve(checkGlobalIpv6()),
    probeShieldVmRuntime()
  ])
  const seatbeltAvailable = isSeatbeltAvailable()
  const vm = settings.isolationTier === 'vm-isolation'
  // First enable has no vm-identity.json yet. That is normal: the identity is
  // created on first launch (ensureShieldVmReady → ensureVmIdentity) and the
  // health check must still run its real sandbox probe instead of reporting
  // "not ready" forever until a session has been started once.
  let identityHostname: string | undefined
  let identityError: unknown
  const profileRoot =
    vm && agent ? resolveShieldAccountProfileDir(userDataDir, agent, accountKey || 'default') : ''
  if (profileRoot) {
    try {
      // First enable has no identity file yet: seed the same identity a launch would use,
      // then probe with it, so the health check never reports "not ready" just for first use.
      identityHostname = (await readVmIdentity(profileRoot))?.hostname
      if (!identityHostname) {
        await ensureShieldAccountProfileDir(userDataDir, agent!, accountKey || 'default')
        identityHostname = (await ensureVmIdentity(profileRoot)).hostname
      }
    } catch (error) {
      identityError = error
    }
  }
  let killSwitchReady = !vm && seatbeltAvailable && settings.killSwitchEnabled
  let exitIp: string | undefined
  let country: string | undefined
  let city: string | undefined
  let isp: string | undefined
  let timezone: string | undefined = node?.timezone
  let hosting: boolean | undefined
  let proxy: boolean | undefined
  let driftDetected = false
  let lastBlockedReason = params.lastBlockedReason

  let sandboxEgressOk: boolean | undefined
  if (node) {
    const url = buildShieldNodeUrl(node)
    const tcp = await probeTcpProxyEndpoint(url, vm ? SHIELD_PROXY_TIMEOUT_MS : 1500)
    killSwitchReady = (vm ? vmRuntime.available : killSwitchReady) && tcp.reachable
    if (vm && vmRuntime.available && vmRuntime.vmName && tcp.reachable) {
      const network = getManagedNetworkIfConfigured()
      const route = buildRouteFromStore(binding, node, accountKey || 'default')
      if (!network) {
        sandboxEgressOk = false
        lastBlockedReason = '受管代理服务未就绪，暂时无法确认隔离环境能否上网'
      } else if (!route) {
        sandboxEgressOk = false
        lastBlockedReason = '还没有配置代理出口，暂时无法确认隔离环境能否上网'
      } else if (identityError) {
        sandboxEgressOk = false
        lastBlockedReason = '隔离环境的账号资料无法读取，请重新打开「完全隔离」后再试'
      } else if (!identityHostname) {
        // No agent means no account profile to read: never probe with an
        // undefined hostname, and do not report "ready" either.
        sandboxEgressOk = false
        lastBlockedReason = '隔离环境尚未就绪，无法确认能正常上网'
      } else {
        try {
          await network.start()
          const verdict = await withProbeProxyListener(
            resolveShieldRoute(route).upstream,
            (endpoint) =>
              probeSandboxEgress(
                dockerHost(vmRuntime.vmName!, vmRuntime.backend),
                identityHostname,
                endpoint
              )
          )
          sandboxEgressOk = verdict.ok
          if (!verdict.ok) {
            lastBlockedReason = plainSandboxReason(verdict.reason)
          }
        } catch (error) {
          sandboxEgressOk = false
          lastBlockedReason = toPlainBlockedReason(
            error instanceof Error ? error.message : undefined
          )
        }
      }
      killSwitchReady = killSwitchReady && sandboxEgressOk === true
    }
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
    vmRuntime: { ...vmRuntime, identityHostname },
    identityHostname,
    networkMode: vm ? vmRuntime.networkMode : undefined,
    probedAt: Date.now(),
    staleAfterMs: SHIELD_HEALTH_STALE_AFTER_MS,
    ...(exitIp ? { exitIp } : {}),
    ...(country ? { country } : {}),
    ...(city ? { city } : {}),
    ...(isp ? { isp } : {}),
    ...(timezone ? { timezone } : {}),
    ...(hosting !== undefined ? { hosting } : {}),
    ...(proxy !== undefined ? { proxy } : {}),
    dnsLeak: dns.status === 'error' || (dns.status === 'warn' && !killSwitchReady),
    ipv6Leak: ipv6.status === 'error' || (ipv6.status === 'warn' && !killSwitchReady),
    seatbeltAvailable,
    killSwitchReady,
    driftDetected,
    ...(lastBlockedReason ? { lastBlockedReason } : {})
  }
}

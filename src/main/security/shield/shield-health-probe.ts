import { readVmIdentity } from './vm/shield-vm-identity'
import { resolveShieldAccountProfileDir } from './shield-account-isolation'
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
    checkSystemDns(),
    Promise.resolve(checkGlobalIpv6()),
    probeShieldVmRuntime()
  ])
  const seatbeltAvailable = isSeatbeltAvailable()
  const vm = settings.isolationTier === 'vm-isolation'
  const identityHostname =
    vm && agent
      ? (
          await readVmIdentity(
            resolveShieldAccountProfileDir(userDataDir, agent, accountKey || 'default')
          )
        )?.hostname
      : undefined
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
      const hostname = identityHostname
      const route = buildRouteFromStore(binding, node, accountKey || 'default')
      if (!network || !hostname || !route) {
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
                hostname,
                endpoint
              )
          )
          sandboxEgressOk = verdict.ok
          if (!verdict.ok) {
            lastBlockedReason = redactShieldText(verdict.reason ?? '隔离环境内无法访问 AI 服务')
          }
        } catch (error) {
          sandboxEgressOk = false
          lastBlockedReason = redactShieldText(
            error instanceof Error ? error.message : '隔离环境内连通性检测失败'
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
        lastBlockedReason = redactShieldText(
          error instanceof Error ? error.message : '出口探测失败'
        )
      }
    } else {
      lastBlockedReason = '代理节点连接不可达'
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

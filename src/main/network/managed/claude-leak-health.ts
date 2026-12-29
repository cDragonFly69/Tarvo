import { runProcess } from '@tavro/process-host'
import { isIP } from 'node:net'
import { checkClaudeController } from './claude-controller'
import { checkEncryptedDns, claudeDohResolver } from './claude-doh-resolver'
import { networkInterfaces } from 'node:os'
import type {
  ClaudeLeakHealthCheckItem,
  ClaudeLeakHealthReport,
  ClaudeProxyGuardState,
  ManagedNetworkSettings
} from '../../../shared/network/managed-network'
import {
  checkExternalClaudeApp,
  checkShellProxyConfig,
  checkSystemClockSkew
} from './claude-leak-hidden-probes'
import { sanitizeProxyUrl } from './claude-proxy-blocked-log'
import { loopbackHost, privateLanHost } from './network-policy'
import { checkTcpReachable } from './system-proxy-probe'

export { checkExternalClaudeApp, checkShellProxyConfig, checkSystemClockSkew }

const CMD_TIMEOUT_MS = 3_000

async function readNetworkConfiguration(program: string, args: string[]): Promise<string> {
  const result = await runProcess({
    program,
    args,
    timeoutMs: CMD_TIMEOUT_MS,
    maxOutputBytes: 1024 * 1024,
    killOnOutputLimit: true
  })
  if (result.code !== 0 || result.timedOut || result.outputTruncated) {
    throw new Error('System network configuration query failed.')
  }
  return result.stdout
}

async function checkTunStatus(): Promise<ClaudeLeakHealthCheckItem> {
  if (process.platform !== 'darwin') {
    return {
      id: 'tun',
      status: 'warn',
      summary: '当前平台需手动确认 VPN／TUN 状态',
      detail: 'Tavro 仅在 macOS 上自动检查虚拟网卡路由。'
    }
  }
  try {
    const stdout = await readNetworkConfiguration('/usr/sbin/netstat', ['-rn'])
    const hasFakeIpOrTunDefault =
      /^(?:198\.18|0\/1|128\.0\/1)\s+\S+\s+\S+\s+utun\d+/m.test(stdout) ||
      /^default\s+\S+\s+\S+\s+utun\d+/m.test(stdout)
    if (hasFakeIpOrTunDefault) {
      return {
        id: 'tun',
        status: 'ok',
        summary: '已检测到虚拟网卡',
        detail: '系统正在通过虚拟网卡转发网络请求。'
      }
    }
    return {
      id: 'tun',
      status: 'warn',
      summary: '未检测到虚拟网卡转发',
      detail: '其他应用可能绕过系统代理。请检查代理软件的虚拟网卡设置。'
    }
  } catch {
    return {
      id: 'tun',
      status: 'warn',
      summary: '无法读取路由表',
      detail: '请手动确认代理客户端是否已开启 TUN 模式。'
    }
  }
}

const SYSTEM_DNS_CACHE_MS = 15_000
let systemDnsCache: { at: number; value: ClaudeLeakHealthCheckItem } | null = null
let systemDnsInFlight: Promise<ClaudeLeakHealthCheckItem> | null = null
let systemDnsEpoch = 0

export function invalidateSystemDnsCache(): void {
  claudeDohResolver.clear()
  systemDnsEpoch += 1
  systemDnsCache = null
  systemDnsInFlight = null
}

export async function checkSystemDns(options?: {
  forceRefresh?: boolean
}): Promise<ClaudeLeakHealthCheckItem> {
  if (process.platform !== 'darwin') {
    return {
      id: 'dns',
      status: 'ok',
      summary: '由代理查询 Claude 域名',
      detail: 'Tavro 托管 Claude 流量不经本机 DNS；非 macOS 系统 DNS 需手动核对。'
    }
  }
  const forceRefresh = options?.forceRefresh === true
  const now = Date.now()
  if (!forceRefresh && systemDnsCache && now - systemDnsCache.at < SYSTEM_DNS_CACHE_MS) {
    return { ...systemDnsCache.value }
  }
  if (!forceRefresh && systemDnsInFlight) {
    return { ...(await systemDnsInFlight) }
  }
  const epochAtStart = systemDnsEpoch
  const pending = (async (): Promise<ClaudeLeakHealthCheckItem> => {
    try {
      const stdout = await readNetworkConfiguration('/usr/sbin/scutil', ['--dns'])
      const firstBlock = stdout.split(/resolver #2/)[0] ?? stdout
      const servers = [...firstBlock.matchAll(/nameserver\[\d+\]\s*:\s*(\S+)/g)]
        .map((match) => match[1]!)
        .slice(0, 6)
      const hasFakeIpDns = servers.some((s) => s.startsWith('198.18.') || s === '127.0.0.1')
      const result: ClaudeLeakHealthCheckItem = hasFakeIpDns
        ? {
            id: 'dns',
            status: 'ok',
            summary: '系统已通过代理查询域名',
            detail: `当前解析器：${servers.join(', ')}`
          }
        : (() => {
            const localOrIsp = servers.filter(
              (s) =>
                !s.startsWith('198.18.') &&
                (privateLanHost(s.split('%')[0]!) || isIP(s.split('%')[0]!) > 0)
            )
            return {
              id: 'dns',
              status: 'warn',
              summary: '系统 DNS 仍指向路由器或运营商',
              detail:
                localOrIsp.length > 0
                  ? `当前解析器：${localOrIsp.join(', ')}。Tavro 托管的 Claude 流量走远端解析，但外部进程查询系统 DNS 仍可能泄漏，建议开启代理客户端 TUN 与 DNS 劫持。`
                  : '未检测到本地接管 DNS。'
            }
          })()
      if (systemDnsEpoch === epochAtStart) {
        systemDnsCache = { at: Date.now(), value: result }
      }
      return result
    } catch {
      return { id: 'dns', status: 'warn', summary: '无法读取系统 DNS 配置' }
    }
  })()
  if (!forceRefresh) {
    systemDnsInFlight = pending
  }
  try {
    return { ...(await pending) }
  } finally {
    if (systemDnsInFlight === pending) {
      systemDnsInFlight = null
    }
  }
}

export function checkGlobalIpv6(): ClaudeLeakHealthCheckItem {
  const publicV6: string[] = []
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    if (!entries || /^(?:lo|utun|awdl|llw)/.test(name)) {
      continue
    }
    for (const entry of entries) {
      if (
        entry.family === 'IPv6' &&
        !entry.internal &&
        !loopbackHost(entry.address) &&
        !privateLanHost(entry.address)
      ) {
        publicV6.push(`${name}: ${entry.address}`)
      }
    }
  }
  if (publicV6.length === 0) {
    return { id: 'ipv6', status: 'ok', summary: '未发现暴露的公网 IPv6 地址' }
  }
  return {
    id: 'ipv6',
    status: 'warn',
    summary: `检测到 ${publicV6.length} 个公网 IPv6 地址`,
    detail: `物理网卡存在公网 IPv6（如 ${publicV6[0]}）。若代理不支持 IPv6，外部应用可能经 IPv6 直连泄漏。`,
    fixCommand: process.platform === 'darwin' ? 'sudo networksetup -setv6off "Wi-Fi"' : undefined
  }
}

export async function checkNetworkServiceClaudeHealth(input: {
  settings: ManagedNetworkSettings
  protectionActive: boolean
  proxyGuard?: ClaudeProxyGuardState
  firstHop?: string
  controllerSecret?: string
  datacenter?: boolean
  serverTimeMs?: number | null
  refreshAuto: () => Promise<{
    url: string | null
    source: 'manual' | 'system' | 'cached' | 'none'
  }>
  probes?: {
    checkExternalClaude?: () => Promise<ClaudeLeakHealthCheckItem>
    checkShellConfig?: (activeProxyUrl: string | null) => Promise<ClaudeLeakHealthCheckItem>
    checkClockSkew?: () => Promise<ClaudeLeakHealthCheckItem>
  }
}): Promise<ClaudeLeakHealthReport> {
  const { mode, url } = input.settings.claudeProxy
  const resolved =
    mode === 'auto'
      ? await input.refreshAuto()
      : {
          url: mode === 'proxy' ? url || null : null,
          source: (mode === 'proxy' && url ? 'manual' : 'none') as 'manual' | 'none'
        }
  const safeResolvedUrl = sanitizeProxyUrl(resolved.url)
  const proxyReachable = resolved.url
    ? await checkTcpReachable(input.firstHop ?? resolved.url)
    : false
  const guardBlocked = input.proxyGuard?.blocked === true
  const proxyItem: ClaudeLeakHealthCheckItem =
    mode === 'inherit' || mode === 'direct'
      ? {
          id: 'proxy',
          status: 'warn',
          summary: 'Claude 防泄漏保护当前已关闭',
          detail:
            '开启「仅 Claude 自动保护」后，Claude 会话将强制走远端解析代理并在断线时阻断直连。'
        }
      : input.proxyGuard?.reason === 'datacenter-ip'
        ? {
            id: 'proxy',
            status: 'error',
            summary: '当前出口为机房 IP，已按设置暂停 Claude 连接，请切换住宅节点后继续。'
          }
        : guardBlocked
          ? {
              id: 'proxy',
              status: 'error',
              summary: '代理已断开或无流量，已自动拦住 Claude 请求',
              detail:
                '为保护您的网络与隐私，当前已暂停放行 Claude 请求；恢复代理软件正常运行后即可继续。'
            }
          : !resolved.url
            ? {
                id: 'proxy',
                status: 'error',
                summary: '未检测到可用上游代理（已阻断直连）',
                detail:
                  '请启动 FlClash／Clash 等代理客户端并开启系统代理，或在设置中手动指定代理地址。'
              }
            : proxyReachable
              ? {
                  id: 'proxy',
                  status: 'ok',
                  summary: `代理连接正常（${safeResolvedUrl ?? resolved.url}）`,
                  detail:
                    resolved.source === 'manual'
                      ? '来源：手动配置。所有 Claude 外部域名均经远端解析，局域网服务自动直连。'
                      : '来源：自动检测系统代理。代理断开或无流量时会自动拦住请求，不会偷偷直连。'
                }
              : {
                  id: 'proxy',
                  status: 'error',
                  summary: `上游代理不可达（${safeResolvedUrl ?? resolved.url}）`,
                  detail:
                    '代理已离线或端口未监听，已自动拦住 Claude 请求以保护您的网络与隐私。请检查代理客户端。'
                }

  const [controller, tunItem, dnsItem, externalClaudeItem, shellConfigItem, clockSkewItem] =
    await Promise.all([
      checkClaudeController(input.settings, input.controllerSecret),
      checkTunStatus(),
      proxyReachable && resolved.url && input.settings.claudeEncryptedDnsFallback !== false
        ? checkEncryptedDns(resolved.url, input.firstHop)
        : checkSystemDns(),
      input.probes?.checkExternalClaude
        ? input.probes.checkExternalClaude()
        : checkExternalClaudeApp(),
      input.probes?.checkShellConfig
        ? input.probes.checkShellConfig(safeResolvedUrl)
        : checkShellProxyConfig({ activeProxyUrl: safeResolvedUrl }),
      input.probes?.checkClockSkew
        ? input.probes.checkClockSkew()
        : checkSystemClockSkew({ serverTimeMs: input.serverTimeMs })
    ])

  return {
    checkedAt: Date.now(),
    mode,
    strictProxy: input.settings.strictProxy,
    protectionActive: input.protectionActive,
    resolvedProxy: safeResolvedUrl,
    proxySource: resolved.source,
    ...(input.proxyGuard ? { proxyGuard: input.proxyGuard } : {}),
    currentNode: controller.currentNode,
    canRestoreNode: controller.canRestoreNode,
    items: [
      input.datacenter && proxyItem.status === 'ok'
        ? { ...proxyItem, status: 'warn', detail: '当前使用的是机房 IP，建议换用住宅节点。' }
        : proxyItem,
      tunItem,
      dnsItem,
      checkGlobalIpv6(),
      externalClaudeItem,
      shellConfigItem,
      clockSkewItem,
      controller.item
    ]
  }
}

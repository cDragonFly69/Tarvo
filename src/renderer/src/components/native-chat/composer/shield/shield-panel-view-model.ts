import { translate } from '@/i18n/i18n'
import { agentRuntimeId } from '../../../../../../shared/native-chat/agent-runtime'
import type {
  ClaudeLeakHealthReport,
  ManagedNetworkStatus
} from '../../../../../../shared/network/managed-network'
import type {
  ShieldCheckItem,
  ShieldChipTone,
  ShieldEngineId,
  ShieldExitDetails,
  ShieldSnapshot
} from './shield-panel-types'

export const SHIELD_STALE_THRESHOLD_MS = 30 * 60 * 1000

const ENGINE_LABELS: Record<ShieldEngineId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  deepseek: 'DeepSeek',
  grok: 'Grok'
}

export function resolveShieldEngine(agent: string | undefined): ShieldEngineId | null {
  const normalized = agent?.trim().toLowerCase() ?? ''
  if (!normalized) {
    return null
  }
  if (normalized === 'deepseek') {
    return 'deepseek'
  }
  if (normalized === 'grok') {
    return 'grok'
  }
  const runtime = agentRuntimeId(normalized)
  switch (runtime) {
    case 'claude-code':
      return 'claude'
    case 'codex':
      return 'codex'
    case 'antigravity':
      return 'antigravity'
    case 'deepseek-harness':
      return 'deepseek'
    case 'grok-build':
      return 'grok'
    default:
      return null
  }
}

export function formatShieldEngineLabel(engine: ShieldEngineId): string {
  return ENGINE_LABELS[engine]
}

export function isShieldProbeStale(lastProbedAt: number | null, now = Date.now()): boolean {
  if (lastProbedAt === null) {
    return true
  }
  return now - lastProbedAt > SHIELD_STALE_THRESHOLD_MS
}

export function deriveShieldChipState(
  snapshot: ShieldSnapshot,
  now = Date.now()
): { tone: ShieldChipTone; isStale: boolean } {
  const hasNodes = snapshot.nodes.length > 0
  const isStale = hasNodes ? isShieldProbeStale(snapshot.lastProbedAt, now) : false
  if (snapshot.settings.tier === 'off') {
    return { tone: 'off', isStale }
  }
  const hasCheckError = snapshot.checks.some((item) => item.status === 'error')
  if (snapshot.driftDetected || (hasNodes && !snapshot.proxyConnected) || hasCheckError) {
    return { tone: 'blocked', isStale }
  }
  if (isStale) {
    return { tone: 'stale', isStale }
  }
  return { tone: 'protected', isStale }
}

function buildDefaultChecks(
  tier: ShieldSnapshot['settings']['tier'],
  killSwitchEnabled: boolean,
  proxyConnected: boolean,
  managedHealth?: ClaudeLeakHealthReport | null
): ShieldCheckItem[] {
  if (tier === 'off' || !managedHealth) {
    return [
      { id: 'seatbelt', status: 'off' },
      { id: 'killSwitch', status: 'off' },
      { id: 'dns', status: 'off' },
      { id: 'ipv6', status: 'off' }
    ]
  }
  const dnsItem = managedHealth?.items.find((item) => item.id === 'dns')
  const ipv6Item = managedHealth?.items.find((item) => item.id === 'ipv6')
  return [
    { id: 'seatbelt', status: 'ok' },
    { id: 'killSwitch', status: killSwitchEnabled ? (proxyConnected ? 'ok' : 'error') : 'warn' },
    {
      id: 'dns',
      status: dnsItem?.status === 'error' ? 'error' : dnsItem?.status === 'warn' ? 'warn' : 'ok'
    },
    {
      id: 'ipv6',
      status: ipv6Item?.status === 'error' ? 'error' : ipv6Item?.status === 'warn' ? 'warn' : 'ok'
    }
  ]
}

export function createFallbackShieldSnapshot(
  engine: ShieldEngineId,
  managedNetwork?: ManagedNetworkStatus | null,
  managedHealth?: ClaudeLeakHealthReport | null,
  now = Date.now()
): ShieldSnapshot {
  const proxyItem = managedHealth?.items.find((item) => item.id === 'proxy')
  const tier = 'standard' as const
  const killSwitchEnabled = managedNetwork?.settings.strictProxy ?? true
  const resolvedProxy =
    managedHealth?.resolvedProxy ||
    managedNetwork?.settings.proxyUrl ||
    managedNetwork?.settings.claudeProxy.url ||
    ''

  let parsedHost = ''
  let parsedPort = 7890
  let parsedProtocol: 'http' | 'https' | 'socks5' = 'http'
  if (resolvedProxy) {
    try {
      const url = new URL(resolvedProxy)
      parsedHost = url.hostname
      parsedPort = Number(url.port) || (url.protocol === 'https:' ? 443 : 7890)
      if (url.protocol === 'socks5:' || url.protocol === 'https:' || url.protocol === 'http:') {
        parsedProtocol = url.protocol.slice(0, -1) as 'http' | 'https' | 'socks5'
      }
    } catch {
      parsedHost = resolvedProxy
    }
  }

  const nodes = parsedHost
    ? [
        {
          id: 'default-upstream',
          label: translate(
            'components.native-chat.composer.shield.upstreamProxy',
            'Upstream proxy'
          ),
          protocol: parsedProtocol,
          host: parsedHost,
          port: parsedPort
        }
      ]
    : []
  const proxyConnected = nodes.length === 0 ? true : proxyItem?.status !== 'error'

  return {
    engine,
    account: {
      id: 'default',
      label: translate('components.native-chat.composer.shield.defaultAccount', 'Default account'),
      boundNodeId: null,
      trustedExit: null
    },
    settings: {
      tier,
      killSwitchEnabled,
      driftGuardEnabled: true,
      privacySanitizeEnabled: true
    },
    exit: null,
    trustedExit: null,
    driftDetected: false,
    proxyConnected,
    lastProbedAt: managedHealth ? now : null,
    checks: buildDefaultChecks(tier, killSwitchEnabled, proxyConnected, managedHealth),
    nodes
  }
}

export function redactIpAddress(ip: string): string {
  if (ip.includes('.')) {
    const parts = ip.split('.')
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.*.*`
    }
  }
  if (ip.includes(':')) {
    const parts = ip.split(':')
    return `${parts.slice(0, 2).join(':')}::*`
  }
  return '***'
}

function formatExitSummary(exit: ShieldExitDetails | null): string {
  if (!exit) {
    return 'unavailable'
  }
  const location = exit.region ? `${exit.country} / ${exit.region}` : exit.country
  return `${redactIpAddress(exit.ip)} (${location}, ${exit.asn} ${exit.org}, ${exit.ispKind})`
}

export function buildRedactedDiagnosticReport(snapshot: ShieldSnapshot): string {
  const boundNode = snapshot.nodes.find((node) => node.id === snapshot.account.boundNodeId)
  const checksLine = snapshot.checks.map((item) => `${item.id}=${item.status}`).join(', ')
  return [
    `Tavro Shield Diagnostic Report`,
    `Engine: ${formatShieldEngineLabel(snapshot.engine)}`,
    `Tier: ${snapshot.settings.tier}`,
    `Switches: killSwitch=${snapshot.settings.killSwitchEnabled}, driftGuard=${snapshot.settings.driftGuardEnabled}, privacySanitize=${snapshot.settings.privacySanitizeEnabled}`,
    `ProxyConnected: ${snapshot.proxyConnected}`,
    `DriftDetected: ${snapshot.driftDetected}`,
    `CurrentExit: ${formatExitSummary(snapshot.exit)}`,
    `TrustedExit: ${formatExitSummary(snapshot.trustedExit)}`,
    `BoundNode: ${boundNode ? `${boundNode.protocol}://${boundNode.host}:${boundNode.port}` : 'follow-default'}`,
    `Checks: ${checksLine}`,
    `LastProbedAt: ${snapshot.lastProbedAt ? new Date(snapshot.lastProbedAt).toISOString() : 'never'}`
  ].join('\n')
}

export function toPlainShieldUiError(cause: unknown, fallback: string): string {
  if (cause === null || cause === undefined) {
    return fallback
  }
  console.warn('[TavroShield]', cause)
  const raw = (cause instanceof Error ? cause.message : String(cause)).toLowerCase()
  if (raw.includes('eperm') || raw.includes('eacces') || raw.includes('not permitted')) {
    return '缺少系统操作权限，请在系统设置中允许权限或手动打开相关软件后重试。'
  }
  if (raw.includes('timeout') || raw.includes('timed out')) {
    return '操作等待超时，请确认虚拟环境或网络正常后点击重试。'
  }
  if (
    raw.includes('econnrefused') ||
    raw.includes('enotfound') ||
    raw.includes('econnreset') ||
    raw.includes('network')
  ) {
    return '网络连接异常，请检查本地代理或网络后重试。'
  }
  return fallback
}

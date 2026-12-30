import type {
  NetworkDeepAuditAiPlatform,
  NetworkDeepAuditEndpoint,
  NetworkDeepAuditIpv6,
  NetworkDeepAuditItem,
  NetworkDeepAuditLatencyGap,
  NetworkDeepAuditOptimizeActionId,
  NetworkDeepAuditProxyHeaders,
  NetworkDeepAuditQuicUdp,
  NetworkDeepAuditReport,
  NetworkDeepAuditTcpOs,
  NetworkDeepAuditTcpStack
} from '../../../shared/security/network-deep-audit-types'
import { countryNameFromCode, normalizeTwoLetterCountry } from './network-egress-country'

const RESTRICTED_AI_REGION_CODES = new Set(['CN', 'HK', 'MO', 'RU', 'IR', 'KP', 'BY', 'SY', 'CU'])

export function isRestrictedAiRegion(countryCode: string | undefined | null): boolean {
  const normalized = normalizeTwoLetterCountry(countryCode ?? undefined)
  return Boolean(normalized && RESTRICTED_AI_REGION_CODES.has(normalized))
}

export function expectedTcpOsForPlatform(
  platform: 'darwin' | 'win32' | 'linux' | 'other'
): NetworkDeepAuditTcpOs {
  return platform === 'darwin'
    ? 'macos'
    : platform === 'win32'
      ? 'windows'
      : platform === 'linux'
        ? 'linux'
        : 'unknown'
}

export type EvaluateDeepAuditInput = {
  checkedAt: number
  localPlatform: 'darwin' | 'win32' | 'linux' | 'other'
  proxyUrl: string | null
  primaryCountryCode?: string
  primaryAsn?: string
  primaryOrg?: string
  endpoints: NetworkDeepAuditEndpoint[]
  ipv6: NetworkDeepAuditIpv6
  proxyHeaders: NetworkDeepAuditProxyHeaders
  tcpStack: Omit<NetworkDeepAuditTcpStack, 'osMismatch'>
  latencyGap: NetworkDeepAuditLatencyGap
  aiPlatforms: Omit<NetworkDeepAuditAiPlatform, 'consistentWithPrimary' | 'restrictedRegion'>[]
  quicUdp: Omit<NetworkDeepAuditQuicUdp, 'udpBypassLeak'>
  proxyControllerAvailable: boolean
  proxyAutoSwitchActive: boolean
  currentProxyNode?: string
  strictProxyEnabled: boolean
  claudeGuardEnabled: boolean
  encryptedDnsEnabled: boolean
  telemetryBlockEnabled: boolean
}

export function evaluateNetworkDeepAudit(input: EvaluateDeepAuditInput): NetworkDeepAuditReport {
  const observedIps = input.endpoints.map((e) => e.ip).filter((ip): ip is string => Boolean(ip))
  const uniqueIps = new Set(observedIps)
  const primaryIp =
    input.endpoints.find((e) => e.id === 'cloudflare' && e.ip)?.ip ??
    input.endpoints.find((e) => e.id === 'observer' && e.ip)?.ip ??
    input.endpoints.find((e) => e.id === 'ipv4' && e.ip)?.ip ??
    null
  const endpointsConsistent = observedIps.length >= 2 && uniqueIps.size === 1

  const primaryCountryCode =
    normalizeTwoLetterCountry(input.primaryCountryCode) ??
    normalizeTwoLetterCountry(input.endpoints.find((e) => e.countryCode)?.countryCode)
  const primaryCountryName = primaryCountryCode
    ? countryNameFromCode(primaryCountryCode)
    : undefined

  const expectedOs = expectedTcpOsForPlatform(input.localPlatform)
  const tcpStack: NetworkDeepAuditTcpStack = {
    ...input.tcpStack,
    osMismatch: Boolean(
      input.tcpStack.available &&
      input.tcpStack.synOs !== 'unknown' &&
      expectedOs !== 'unknown' &&
      input.tcpStack.synOs !== expectedOs
    )
  }

  const aiPlatforms: NetworkDeepAuditAiPlatform[] = input.aiPlatforms.map((platform) => {
    const countryCode = normalizeTwoLetterCountry(platform.countryCode)
    const countryName = countryCode ? countryNameFromCode(countryCode) : platform.countryName
    return {
      ...platform,
      ...(countryCode ? { countryCode } : {}),
      ...(countryName ? { countryName } : {}),
      consistentWithPrimary: Boolean(
        platform.reachable && platform.ip && (!primaryIp || platform.ip === primaryIp)
      ),
      restrictedRegion: isRestrictedAiRegion(countryCode)
    }
  })

  const tcpSourceIp = input.quicUdp.tcpSourceIp ?? primaryIp
  const quicUdp: NetworkDeepAuditQuicUdp = {
    ...input.quicUdp,
    tcpSourceIp,
    udpBypassLeak: Boolean(
      input.quicUdp.udpReachable &&
      input.quicUdp.udpSourceIp &&
      tcpSourceIp &&
      input.quicUdp.udpSourceIp !== tcpSourceIp
    )
  }

  const items: NetworkDeepAuditItem[] = []

  // 1. Multi-endpoint consistency
  const multiActions: NetworkDeepAuditOptimizeActionId[] = []
  if (!endpointsConsistent || input.proxyAutoSwitchActive) {
    if (input.proxyControllerAvailable) {
      multiActions.push('pin-current-node')
    }
    if (!input.strictProxyEnabled) {
      multiActions.push('enable-strict-proxy')
    }
    multiActions.push('trust-egress-baseline')
  }
  items.push({
    id: 'multi-endpoint',
    status:
      observedIps.length === 0 || uniqueIps.size > 1
        ? 'error'
        : input.proxyAutoSwitchActive || observedIps.length < 2
          ? 'warn'
          : 'ok',
    autoFixable: multiActions.length > 0,
    recommendedActions: multiActions
  })

  // 2. IPv6 egress
  const ipv6Actions: NetworkDeepAuditOptimizeActionId[] = []
  let ipv6ManualCmd: string | undefined
  if (input.ipv6.bypassDetected) {
    if (!input.strictProxyEnabled) {
      ipv6Actions.push('enable-strict-proxy')
    }
    ipv6Actions.push('disable-ipv6-manual')
    if (input.localPlatform === 'darwin') {
      ipv6ManualCmd = 'sudo networksetup -setv6off "Wi-Fi"'
    }
  } else if (input.ipv6.localPublicAddresses.length > 0 && !input.strictProxyEnabled) {
    ipv6Actions.push('enable-strict-proxy')
  }
  items.push({
    id: 'ipv6-egress',
    status: input.ipv6.bypassDetected
      ? 'error'
      : input.ipv6.localPublicAddresses.length > 0 && !input.strictProxyEnabled
        ? 'warn'
        : 'ok',
    autoFixable: ipv6Actions.some((a) => a !== 'disable-ipv6-manual'),
    recommendedActions: ipv6Actions,
    ...(ipv6ManualCmd ? { manualCommand: ipv6ManualCmd } : {})
  })

  // 3. Proxy headers
  const headerActions: NetworkDeepAuditOptimizeActionId[] = []
  if (input.proxyHeaders.leaked) {
    if (!input.strictProxyEnabled) {
      headerActions.push('enable-strict-proxy')
    }
    if (input.proxyControllerAvailable) {
      headerActions.push('select-fastest-node')
    }
  }
  items.push({
    id: 'proxy-headers',
    status: !input.proxyHeaders.available ? 'info' : input.proxyHeaders.leaked ? 'warn' : 'ok',
    autoFixable: headerActions.length > 0,
    recommendedActions: headerActions
  })

  // 4. TCP stack
  const tcpActions: NetworkDeepAuditOptimizeActionId[] = []
  if ((tcpStack.isWindowsRelay || tcpStack.lowMss) && input.proxyControllerAvailable) {
    tcpActions.push('select-fastest-node')
  }
  if (tcpStack.osMismatch) {
    tcpActions.push('l3-vpn-guidance')
  }
  items.push({
    id: 'tcp-stack',
    status: !tcpStack.available
      ? 'info'
      : tcpStack.isWindowsRelay || tcpStack.lowMss || tcpStack.osMismatch
        ? 'warn'
        : 'ok',
    autoFixable: tcpActions.includes('select-fastest-node'),
    recommendedActions: tcpActions
  })

  // 5. Latency gap
  const latencyActions: NetworkDeepAuditOptimizeActionId[] =
    input.latencyGap.highRelayOverhead && input.proxyControllerAvailable
      ? ['select-fastest-node']
      : []
  items.push({
    id: 'latency-gap',
    status: !input.latencyGap.available
      ? 'info'
      : input.latencyGap.highRelayOverhead || input.latencyGap.proxySuspected
        ? 'warn'
        : 'ok',
    autoFixable: latencyActions.length > 0,
    recommendedActions: latencyActions
  })

  // 6. AI platforms egress
  const anyRestricted = aiPlatforms.some((p) => p.restrictedRegion)
  const anyMismatch = aiPlatforms.some(
    (p) => p.reachable && p.ip && primaryIp && p.ip !== primaryIp
  )
  const anyUnreachable = aiPlatforms.some((p) => !p.reachable)
  const aiActions: NetworkDeepAuditOptimizeActionId[] = []
  if (anyRestricted || anyMismatch || anyUnreachable || !input.claudeGuardEnabled) {
    if (!input.claudeGuardEnabled) {
      aiActions.push('enable-claude-guard')
    }
    if (!input.encryptedDnsEnabled) {
      aiActions.push('enable-encrypted-dns')
    }
    if (!input.telemetryBlockEnabled) {
      aiActions.push('enable-telemetry-block')
    }
    if (!input.strictProxyEnabled) {
      aiActions.push('enable-strict-proxy')
    }
    if (input.proxyControllerAvailable && (anyRestricted || anyMismatch)) {
      aiActions.push(anyRestricted ? 'select-fastest-node' : 'pin-current-node')
    }
  }
  items.push({
    id: 'ai-platforms',
    status:
      anyRestricted || anyMismatch
        ? 'error'
        : anyUnreachable || !input.claudeGuardEnabled
          ? 'warn'
          : 'ok',
    autoFixable: aiActions.length > 0,
    recommendedActions: aiActions
  })

  // 7. QUIC / UDP egress
  const quicActions: NetworkDeepAuditOptimizeActionId[] = []
  if (quicUdp.udpBypassLeak || !quicUdp.quicDisabledInApp || !quicUdp.webrtcNonProxiedUdpDisabled) {
    if (!input.strictProxyEnabled) {
      quicActions.push('enable-strict-proxy')
    }
    if (!input.claudeGuardEnabled) {
      quicActions.push('enable-claude-guard')
    }
    if (!input.telemetryBlockEnabled) {
      quicActions.push('enable-telemetry-block')
    }
  }
  items.push({
    id: 'quic-udp',
    status: quicUdp.udpBypassLeak
      ? 'error'
      : !quicUdp.quicDisabledInApp || !quicUdp.webrtcNonProxiedUdpDisabled
        ? 'warn'
        : 'ok',
    autoFixable: quicActions.length > 0,
    recommendedActions: quicActions
  })

  const issueCount = items.filter((i) => i.status === 'warn' || i.status === 'error').length
  const autoFixableCount = items.filter(
    (i) => (i.status === 'warn' || i.status === 'error') && i.autoFixable
  ).length

  return {
    checkedAt: input.checkedAt,
    localPlatform: input.localPlatform,
    proxyUrl: input.proxyUrl,
    primaryIp,
    ...(primaryCountryCode ? { primaryCountryCode } : {}),
    ...(primaryCountryName ? { primaryCountryName } : {}),
    ...(input.primaryAsn ? { primaryAsn: input.primaryAsn } : {}),
    ...(input.primaryOrg ? { primaryOrg: input.primaryOrg } : {}),
    endpoints: input.endpoints,
    endpointsConsistent,
    ipv6: input.ipv6,
    proxyHeaders: input.proxyHeaders,
    tcpStack,
    latencyGap: input.latencyGap,
    aiPlatforms,
    quicUdp,
    items,
    issueCount,
    autoFixableCount,
    proxyControllerAvailable: input.proxyControllerAvailable,
    proxyAutoSwitchActive: input.proxyAutoSwitchActive,
    ...(input.currentProxyNode ? { currentProxyNode: input.currentProxyNode } : {})
  }
}

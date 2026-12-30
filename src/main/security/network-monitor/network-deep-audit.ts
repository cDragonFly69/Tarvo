import type {
  NetworkDeepAuditEndpoint,
  NetworkDeepAuditReport
} from '../../../shared/security/network-deep-audit-types'
import type {
  NetworkEgress,
  ProxyControllerState
} from '../../../shared/security/network-monitor-types'
import { nodeProxyFetch } from '../../network/node-proxy-fetch'
import type { LocalProxyCandidate } from '../shield/shield-auto-detect'
import { evaluateNetworkDeepAudit } from './network-deep-audit-evaluator'
import {
  AI_PLATFORM_PROBES,
  collectLocalPublicIpv6Addresses,
  probeAiPlatformTrace,
  probeCloudflareEdge,
  probeDirectIpv6Echo,
  probeIpv4Echo,
  probePeetObserver,
  probeUdpStunEgress
} from './network-deep-audit-probes'
import { primaryProxyUrlForCandidates } from './proxy-client-detect'

export { collectLocalPublicIpv6Addresses, probeDirectIpv6Echo, probeUdpStunEgress }

function proxyEnvFor(proxyUrl: string | null): Record<string, string> {
  if (!proxyUrl) {
    return {}
  }
  return {
    HTTP_PROXY: proxyUrl,
    HTTPS_PROXY: proxyUrl,
    ALL_PROXY: proxyUrl,
    http_proxy: proxyUrl,
    https_proxy: proxyUrl,
    all_proxy: proxyUrl,
    NO_PROXY: '',
    no_proxy: ''
  }
}

function normalizePlatform(platform: NodeJS.Platform): 'darwin' | 'win32' | 'linux' | 'other' {
  return platform === 'darwin' || platform === 'win32' || platform === 'linux' ? platform : 'other'
}

export type NetworkDeepAuditOptions = {
  proxyCandidates?: readonly LocalProxyCandidate[]
  proxyUrl?: string | null
  cachedEgress?: NetworkEgress | null
  proxyControllerState?: ProxyControllerState | null
  strictProxyEnabled?: boolean
  claudeGuardEnabled?: boolean
  encryptedDnsEnabled?: boolean
  telemetryBlockEnabled?: boolean
  quicDisabledInApp?: boolean
  webrtcNonProxiedUdpDisabled?: boolean
  platform?: NodeJS.Platform
  now?: () => number
  fetchImpl?: typeof nodeProxyFetch
  probeUdpStun?: () => Promise<{ reachable: boolean; ip: string | null }>
  probeDirectIpv6?: () => Promise<{ reachable: boolean; ip: string | null }>
  readLocalIpv6?: () => string[]
}

export async function runNetworkDeepAudit(
  options: NetworkDeepAuditOptions = {}
): Promise<NetworkDeepAuditReport> {
  const fetchImpl = options.fetchImpl ?? nodeProxyFetch
  const now = options.now ?? (() => Date.now())
  const proxyUrl =
    options.proxyUrl !== undefined
      ? options.proxyUrl
      : primaryProxyUrlForCandidates(options.proxyCandidates ?? [])
  const env = proxyEnvFor(proxyUrl)

  const [peetRes, ipv4Res, cfRes, aiResults, directIpv6, udpStun] = await Promise.all([
    probePeetObserver(fetchImpl, env, now),
    probeIpv4Echo(fetchImpl, env, now),
    probeCloudflareEdge(fetchImpl, env, now),
    Promise.all(
      AI_PLATFORM_PROBES.map((entry) => probeAiPlatformTrace(entry, fetchImpl, env, now))
    ),
    (options.probeDirectIpv6 ?? (() => probeDirectIpv6Echo(fetchImpl)))(),
    (options.probeUdpStun ?? (() => probeUdpStunEgress()))()
  ])

  const cached = options.cachedEgress
  const sharedMeta = (ip: string | null) =>
    ip && cached && cached.ip === ip
      ? {
          countryCode: cached.countryCode,
          countryName: cached.countryName,
          asn: cached.asn,
          org: cached.asnOrg || cached.org || cached.carrierName
        }
      : {}

  const observerEndpoint: NetworkDeepAuditEndpoint = {
    id: 'observer',
    label: 'TCP/TLS 观测点',
    ip: peetRes.parsed?.ip ?? null,
    ...sharedMeta(peetRes.parsed?.ip ?? null),
    latencyMs: peetRes.latencyMs,
    ...(peetRes.error ? { error: peetRes.error } : {})
  }
  const ipv4Endpoint: NetworkDeepAuditEndpoint = { ...ipv4Res, ...sharedMeta(ipv4Res.ip) }
  const cfEndpoint: NetworkDeepAuditEndpoint = {
    id: cfRes.id,
    label: cfRes.label,
    ip: cfRes.ip,
    ...sharedMeta(cfRes.ip),
    ...(cfRes.countryCode ? { countryCode: cfRes.countryCode } : {}),
    ...(cfRes.countryName ? { countryName: cfRes.countryName } : {}),
    ...(cfRes.colo ? { colo: cfRes.colo } : {}),
    latencyMs: cfRes.latencyMs,
    ...(cfRes.error ? { error: cfRes.error } : {})
  }

  const controller = options.proxyControllerState
  const strictProxyEnabled = options.strictProxyEnabled === true
  const claudeGuardEnabled = options.claudeGuardEnabled !== false
  const quicDisabledInApp = options.quicDisabledInApp ?? (strictProxyEnabled || claudeGuardEnabled)
  const webrtcNonProxiedUdpDisabled =
    options.webrtcNonProxiedUdpDisabled ?? (strictProxyEnabled || claudeGuardEnabled)

  return evaluateNetworkDeepAudit({
    checkedAt: now(),
    localPlatform: normalizePlatform(options.platform ?? process.platform),
    proxyUrl,
    primaryCountryCode: cached?.countryCode ?? cfEndpoint.countryCode,
    primaryAsn: cached?.asn,
    primaryOrg: cached?.asnOrg || cached?.org || cached?.carrierName,
    endpoints: [observerEndpoint, ipv4Endpoint, cfEndpoint],
    ipv6: {
      reachable: directIpv6.reachable,
      ip: directIpv6.ip,
      localPublicAddresses: (options.readLocalIpv6 ?? collectLocalPublicIpv6Addresses)(),
      bypassDetected: directIpv6.reachable
    },
    proxyHeaders: peetRes.parsed?.proxyHeaders ?? {
      available: false,
      via: null,
      forwarded: null,
      xForwardedFor: null,
      otherDetected: [],
      leaked: false
    },
    tcpStack: peetRes.parsed?.tcpStack ?? {
      available: false,
      synOs: 'unknown',
      ttl: null,
      initialTtl: null,
      hops: null,
      mss: null,
      mtu: null,
      windowSize: null,
      windowScale: null,
      ja4t: null,
      p0f: null,
      isWindowsRelay: false,
      lowMss: false
    },
    latencyGap: peetRes.parsed?.latencyGap ?? {
      available: false,
      clientRttMs: null,
      observerRttMs: null,
      gapMs: null,
      proxySuspected: false,
      highRelayOverhead: false
    },
    aiPlatforms: aiResults,
    quicUdp: {
      quicDisabledInApp,
      webrtcNonProxiedUdpDisabled,
      udpReachable: udpStun.reachable,
      udpSourceIp: udpStun.ip,
      tcpSourceIp: cfEndpoint.ip ?? observerEndpoint.ip ?? ipv4Endpoint.ip ?? null,
      http3Observed: Boolean(cfRes.httpVersion && /^http\/3/i.test(cfRes.httpVersion))
    },
    proxyControllerAvailable: Boolean(controller?.available),
    proxyAutoSwitchActive: Boolean(
      controller?.available && controller.isAutoSwitch && !controller.isPinned
    ),
    currentProxyNode: controller?.currentNode,
    strictProxyEnabled,
    claudeGuardEnabled,
    encryptedDnsEnabled: options.encryptedDnsEnabled !== false,
    telemetryBlockEnabled: options.telemetryBlockEnabled !== false
  })
}

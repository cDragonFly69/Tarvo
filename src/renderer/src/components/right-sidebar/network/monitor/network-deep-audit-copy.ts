import type {
  NetworkDeepAuditCheckId,
  NetworkDeepAuditItem,
  NetworkDeepAuditReport,
  NetworkDeepAuditTcpOs
} from '../../../../../../shared/security/network-deep-audit-types'
import type { useTranslate } from '@/i18n/use-translate'

type TranslateFn = ReturnType<typeof useTranslate>

export function tcpOsLabel(os: NetworkDeepAuditTcpOs, t: TranslateFn): string {
  switch (os) {
    case 'linux':
      return t('components.rightSidebar.network.deepAuditOsLinux', 'Linux')
    case 'windows':
      return 'Windows'
    case 'macos':
      return 'macOS'
    case 'unknown':
      return t('components.rightSidebar.network.detailUnknown', 'Unknown')
  }
}

export function deepAuditCheckTitle(id: NetworkDeepAuditCheckId, t: TranslateFn): string {
  switch (id) {
    case 'multi-endpoint':
      return t('components.rightSidebar.network.deepAuditTitleMultiEndpoint', 'Endpoints')
    case 'ipv6-egress':
      return t('components.rightSidebar.network.deepAuditTitleIpv6', 'IPv6')
    case 'proxy-headers':
      return t('components.rightSidebar.network.deepAuditTitleProxyHeaders', 'Proxy headers')
    case 'tcp-stack':
      return t('components.rightSidebar.network.deepAuditTitleTcpStack', 'TCP stack')
    case 'latency-gap':
      return t('components.rightSidebar.network.deepAuditTitleLatencyGap', 'Latency gap')
    case 'ai-platforms':
      return t('components.rightSidebar.network.deepAuditTitleAiPlatforms', 'AI platforms')
    case 'quic-udp':
      return t('components.rightSidebar.network.deepAuditTitleQuicUdp', 'QUIC / UDP')
  }
}

export function deepAuditCheckSummary(
  item: NetworkDeepAuditItem,
  report: NetworkDeepAuditReport,
  t: TranslateFn
): string {
  switch (item.id) {
    case 'multi-endpoint': {
      const okCount = report.endpoints.filter((e) => Boolean(e.ip)).length
      if (okCount === 0) {
        return t('components.rightSidebar.network.deepAuditMultiNone', 'Unreachable')
      }
      if (!report.endpointsConsistent) {
        return t('components.rightSidebar.network.deepAuditMultiMismatch', 'Mismatch')
      }
      return report.proxyAutoSwitchActive
        ? t('components.rightSidebar.network.deepAuditMultiAutoSwitch', 'Auto-switch')
        : t('components.rightSidebar.network.deepAuditMultiConsistent', '{{count}}/3 match', {
            count: okCount
          })
    }
    case 'ipv6-egress': {
      if (report.ipv6.bypassDetected) {
        return t('components.rightSidebar.network.deepAuditIpv6Bypass', 'Bypass')
      }
      if (report.ipv6.localPublicAddresses.length > 0 && item.status === 'warn') {
        return t('components.rightSidebar.network.deepAuditIpv6LocalPresent', 'Public NIC')
      }
      return t('components.rightSidebar.network.deepAuditIpv6Clean', 'No bypass')
    }
    case 'proxy-headers': {
      if (!report.proxyHeaders.available) {
        return t('components.rightSidebar.network.deepAuditUnavailable', 'N/A')
      }
      return report.proxyHeaders.leaked
        ? t('components.rightSidebar.network.deepAuditHeadersLeaked', 'Leaked')
        : t('components.rightSidebar.network.deepAuditHeadersClean', 'Clean')
    }
    case 'tcp-stack': {
      if (!report.tcpStack.available) {
        return t('components.rightSidebar.network.deepAuditUnavailable', 'N/A')
      }
      const osText = tcpOsLabel(report.tcpStack.synOs, t)
      const ttlText = report.tcpStack.ttl !== null ? `TTL ${report.tcpStack.ttl}` : ''
      if (report.tcpStack.lowMss && report.tcpStack.mss !== null) {
        return t('components.rightSidebar.network.deepAuditTcpLowMss', 'MSS {{mss}}', {
          mss: report.tcpStack.mss
        })
      }
      return ttlText ? `${osText} · ${ttlText}` : osText
    }
    case 'latency-gap': {
      if (!report.latencyGap.available) {
        return t('components.rightSidebar.network.deepAuditUnavailable', 'N/A')
      }
      if (report.latencyGap.gapMs !== null) {
        return `+${report.latencyGap.gapMs} ms`
      }
      return report.latencyGap.clientRttMs !== null ? `${report.latencyGap.clientRttMs} ms` : '—'
    }
    case 'ai-platforms': {
      const restricted = report.aiPlatforms.filter((p) => p.restrictedRegion).length
      const mismatch = report.aiPlatforms.filter(
        (p) => p.reachable && !p.consistentWithPrimary
      ).length
      const reachable = report.aiPlatforms.filter((p) => p.reachable).length
      if (restricted > 0) {
        return t('components.rightSidebar.network.deepAuditAiRestricted', '{{count}} restricted', {
          count: restricted
        })
      }
      if (mismatch > 0) {
        return t('components.rightSidebar.network.deepAuditAiMismatch', '{{count}} split', {
          count: mismatch
        })
      }
      if (reachable === 0) {
        return t('components.rightSidebar.network.deepAuditAiUnreachable', 'Unreachable')
      }
      return t(
        'components.rightSidebar.network.deepAuditAiConsistent',
        '{{reachable}}/{{total}} match',
        {
          reachable,
          total: report.aiPlatforms.length
        }
      )
    }
    case 'quic-udp': {
      if (report.quicUdp.udpBypassLeak) {
        return t('components.rightSidebar.network.deepAuditQuicBypass', 'UDP leak')
      }
      if (!report.quicUdp.quicDisabledInApp || !report.quicUdp.webrtcNonProxiedUdpDisabled) {
        return t('components.rightSidebar.network.deepAuditQuicGuardOff', 'Guard off')
      }
      return report.quicUdp.udpReachable && report.quicUdp.udpSourceIp
        ? t('components.rightSidebar.network.deepAuditQuicSameExit', 'Same exit')
        : t('components.rightSidebar.network.deepAuditQuicBlocked', 'Isolated')
    }
  }
}

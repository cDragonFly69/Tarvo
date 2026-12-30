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
      return t('components.rightSidebar.network.deepAuditOsLinux', 'Linux / Android')
    case 'windows':
      return 'Windows'
    case 'macos':
      return 'macOS'
    case 'unknown':
      return t('components.rightSidebar.network.detailUnknown', 'Unknown')
  }
}

export function platformLabel(
  platform: NetworkDeepAuditReport['localPlatform'],
  t: TranslateFn
): string {
  switch (platform) {
    case 'darwin':
      return 'macOS'
    case 'win32':
      return 'Windows'
    case 'linux':
      return 'Linux'
    case 'other':
      return t('components.rightSidebar.network.detailUnknown', 'Unknown')
  }
}

export function deepAuditCheckTitle(id: NetworkDeepAuditCheckId, t: TranslateFn): string {
  switch (id) {
    case 'multi-endpoint':
      return t('components.rightSidebar.network.deepAuditTitleMultiEndpoint', 'Multi-endpoint exit')
    case 'ipv6-egress':
      return t('components.rightSidebar.network.deepAuditTitleIpv6', 'IPv6 exit')
    case 'proxy-headers':
      return t('components.rightSidebar.network.deepAuditTitleProxyHeaders', 'Proxy headers')
    case 'tcp-stack':
      return t('components.rightSidebar.network.deepAuditTitleTcpStack', 'TCP stack')
    case 'latency-gap':
      return t('components.rightSidebar.network.deepAuditTitleLatencyGap', 'Latency gap')
    case 'ai-platforms':
      return t('components.rightSidebar.network.deepAuditTitleAiPlatforms', 'AI platform exits')
    case 'quic-udp':
      return t('components.rightSidebar.network.deepAuditTitleQuicUdp', 'QUIC (UDP) exit')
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
        return t('components.rightSidebar.network.deepAuditMultiNone', 'No endpoint reachable')
      }
      if (!report.endpointsConsistent) {
        return t('components.rightSidebar.network.deepAuditMultiMismatch', 'Endpoints disagree')
      }
      return report.proxyAutoSwitchActive
        ? t(
            'components.rightSidebar.network.deepAuditMultiAutoSwitch',
            '{{count}} matched (auto-switch active)',
            { count: okCount }
          )
        : t(
            'components.rightSidebar.network.deepAuditMultiConsistent',
            '{{count}} endpoints consistent',
            { count: okCount }
          )
    }
    case 'ipv6-egress': {
      if (report.ipv6.bypassDetected) {
        return t('components.rightSidebar.network.deepAuditIpv6Bypass', 'IPv6 bypass detected')
      }
      if (report.ipv6.localPublicAddresses.length > 0 && item.status === 'warn') {
        return t(
          'components.rightSidebar.network.deepAuditIpv6LocalPresent',
          'Public IPv6 NIC present'
        )
      }
      return t('components.rightSidebar.network.deepAuditIpv6Clean', 'No IPv6 bypass')
    }
    case 'proxy-headers': {
      if (!report.proxyHeaders.available) {
        return t('components.rightSidebar.network.deepAuditUnavailable', 'Unavailable')
      }
      return report.proxyHeaders.leaked
        ? t('components.rightSidebar.network.deepAuditHeadersLeaked', 'Proxy headers detected')
        : t('components.rightSidebar.network.deepAuditHeadersClean', 'No Via or Forwarded headers')
    }
    case 'tcp-stack': {
      if (!report.tcpStack.available) {
        return t('components.rightSidebar.network.deepAuditUnavailable', 'Unavailable')
      }
      const osText = tcpOsLabel(report.tcpStack.synOs, t)
      const ttlText = report.tcpStack.ttl !== null ? `TTL ${report.tcpStack.ttl}` : ''
      if (report.tcpStack.isWindowsRelay) {
        return t(
          'components.rightSidebar.network.deepAuditTcpWindowsRelay',
          'Windows relay ({{ttl}})',
          {
            ttl: ttlText || 'TTL 128'
          }
        )
      }
      if (report.tcpStack.lowMss && report.tcpStack.mss !== null) {
        return t('components.rightSidebar.network.deepAuditTcpLowMss', 'Low MSS ({{mss}})', {
          mss: report.tcpStack.mss
        })
      }
      return `${osText}${ttlText ? ` · ${ttlText}` : ''}`
    }
    case 'latency-gap': {
      if (!report.latencyGap.available) {
        return t('components.rightSidebar.network.deepAuditUnavailable', 'Unavailable')
      }
      if (report.latencyGap.gapMs !== null) {
        return t(
          'components.rightSidebar.network.deepAuditLatencySummary',
          'Gap {{gap}} ms ({{client}} vs {{observer}} ms)',
          {
            gap: report.latencyGap.gapMs,
            client: report.latencyGap.clientRttMs ?? '—',
            observer: report.latencyGap.observerRttMs ?? '—'
          }
        )
      }
      return report.latencyGap.clientRttMs !== null
        ? t('components.rightSidebar.network.milliseconds', '{{value}} ms', {
            value: report.latencyGap.clientRttMs
          })
        : '—'
    }
    case 'ai-platforms': {
      const restricted = report.aiPlatforms.filter((p) => p.restrictedRegion).length
      const mismatch = report.aiPlatforms.filter(
        (p) => p.reachable && !p.consistentWithPrimary
      ).length
      const reachable = report.aiPlatforms.filter((p) => p.reachable).length
      if (restricted > 0) {
        return t(
          'components.rightSidebar.network.deepAuditAiRestricted',
          '{{count}} platform in restricted region',
          { count: restricted }
        )
      }
      if (mismatch > 0) {
        return t(
          'components.rightSidebar.network.deepAuditAiMismatch',
          '{{count}} platform exit differs',
          { count: mismatch }
        )
      }
      if (reachable === 0) {
        return t(
          'components.rightSidebar.network.deepAuditAiUnreachable',
          'AI platforms unreachable'
        )
      }
      return t(
        'components.rightSidebar.network.deepAuditAiConsistent',
        '{{reachable}}/{{total}} consistent',
        {
          reachable,
          total: report.aiPlatforms.length
        }
      )
    }
    case 'quic-udp': {
      if (report.quicUdp.udpBypassLeak) {
        return t('components.rightSidebar.network.deepAuditQuicBypass', 'UDP/QUIC bypass leak')
      }
      if (!report.quicUdp.quicDisabledInApp || !report.quicUdp.webrtcNonProxiedUdpDisabled) {
        return t(
          'components.rightSidebar.network.deepAuditQuicGuardOff',
          'App QUIC/UDP guard inactive'
        )
      }
      return report.quicUdp.udpReachable && report.quicUdp.udpSourceIp
        ? t('components.rightSidebar.network.deepAuditQuicSameExit', 'No HTTP/3 · UDP same exit')
        : t('components.rightSidebar.network.deepAuditQuicBlocked', 'No HTTP/3 · UDP isolated')
    }
  }
}

import type { Translate } from '@/i18n/use-translate'
import type { GuideKey } from './environment-check-copy'

export function environmentCheckGuidance(
  t: Translate,
  key: GuideKey,
  values: Record<string, string>
): string {
  switch (key) {
    case 'proxyNoProxy':
      return t(
        'muyu.environmentCheck.guide.proxyNoProxy',
        'Turn on a proxy or VPN (Clash, Surge, V2Ray…) and pick a non-mainland node, or enter a manual proxy in network settings, then check again.',
        values
      )
    case 'proxyMainland':
      return t(
        'muyu.environmentCheck.guide.proxyMainland',
        'The proxy IP is in mainland China. Switch the node to a non-mainland region (United States, Singapore, Japan, Taiwan…), then check again.',
        values
      )
    case 'proxyRestrictedRegion':
      return t(
        'muyu.environmentCheck.guide.proxyRestrictedRegion',
        'The proxy IP region (Hong Kong, Macau, Russia…) is not supported by Claude. Switch to the United States, Singapore, Japan or Taiwan, then check again.',
        values
      )
    case 'proxyDatacenterIp':
      return t(
        'muyu.environmentCheck.guide.proxyDatacenterIp',
        'Shared cloud datacenter IPs carry higher ban risk. Bind a static residential ISP node, or give Claude a fixed single-node proxy port.',
        values
      )
    case 'proxyUnreachable':
      return t(
        'muyu.environmentCheck.guide.proxyUnreachable',
        'The proxy IP location could not be identified right now (the lookup service may be down). This does not block networking; check again or continue.',
        values
      )
    case 'locationMac':
      return t(
        'muyu.environmentCheck.guide.locationMac',
        'Open System Settings → Privacy & Security → Location Services, turn location services off, then check again.',
        values
      )
    case 'locationWin':
      return t(
        'muyu.environmentCheck.guide.locationWin',
        'Use One-click fix above, or open Windows Settings → Privacy & security → Location and turn location services off.',
        values
      )
    case 'locationLinux':
      return t(
        'muyu.environmentCheck.guide.locationLinux',
        'Use One-click fix above, or turn location services off in Settings → Privacy.',
        values
      )
    case 'locationGeoMismatch':
      return t(
        'muyu.environmentCheck.guide.locationGeoMismatch',
        "Turn off this computer's location services so its coordinates stop conflicting with the proxy IP, then check again.",
        values
      )
    case 'clockSkew':
      return t(
        'muyu.environmentCheck.guide.clockSkew',
        'Open Date & Time settings and enable automatic network time (NTP), then check again.',
        values
      )
    case 'timezoneAuto':
      return t(
        'muyu.environmentCheck.guide.timezoneAuto',
        "Use One-click fix to set this computer's time zone to {{timezone}} (administrator approval may be needed), or change it in Date & Time.",
        values
      )
    case 'timezoneManual':
      return t(
        'muyu.environmentCheck.guide.timezoneManual',
        'Connect to a non-mainland proxy IP first, or set the time zone in Date & Time to a non-mainland zone that matches the proxy IP.',
        values
      )
    case 'regionAuto':
      return t(
        'muyu.environmentCheck.guide.regionAuto',
        "Use One-click fix to set this computer's region to {{region}}, or change it in Language & Region.",
        values
      )
    case 'regionManual':
      return t(
        'muyu.environmentCheck.guide.regionManual',
        'Connect to a non-mainland proxy IP first, or set the region in Language & Region to match the proxy IP.',
        values
      )
    case 'languageAuto':
      return t(
        'muyu.environmentCheck.guide.languageAuto',
        'Use One-click fix to make {{language}} the preferred system language, or move it to the top in Language & Region.',
        values
      )
    case 'languageWinTarget':
      return t(
        'muyu.environmentCheck.guide.languageWinTarget',
        'Open Windows Settings → Time & language → Language & region, set the Windows display language to {{language}}, sign out and back in, then check again.',
        values
      )
    case 'languageManual':
      return t(
        'muyu.environmentCheck.guide.languageManual',
        "Connect to a non-mainland proxy IP first, or set the preferred system language to the proxy IP's local language.",
        values
      )
    case 'externalClaudeDesktop':
      return t(
        'muyu.environmentCheck.guide.externalClaudeDesktop',
        'Quit the standalone official Claude desktop client while using this app, so its background requests cannot bypass the proxy and shift the exit IP.',
        values
      )
    case 'aiRegionBlocked':
      return t(
        'muyu.environmentCheck.guide.aiRegionBlocked',
        '{{providers}} block the current proxy IP region. Switch the node to a supported region (United States, Singapore, Japan…), then check again.',
        values
      )
    case 'aiUnreachable':
      return t(
        'muyu.environmentCheck.guide.aiUnreachable',
        'This network path cannot reach {{providers}}. Check that the proxy node works or change the proxy in network settings, then check again.',
        values
      )
    case 'proxyDnsMismatch':
      return t(
        'muyu.environmentCheck.guide.proxyDnsMismatch',
        "The DNS egress and the connection egress resolve to different countries (for example connection in the US, DNS in Singapore). Point the proxy's default node and DNS at the same region, then check again.",
        values
      )
    case 'aiDnsLeak':
      return t(
        'muyu.environmentCheck.guide.aiDnsLeak',
        "DNS for AI endpoints is resolved from a different or restricted region. Route the proxy's default node and DNS through the same supported non-mainland node (or enable global mode / disable local DNS fallback), then check again.",
        values
      )
    case 'dnsUnavailable':
      return t(
        'muyu.environmentCheck.guide.dnsUnavailable',
        'The DNS egress region could not be measured (the lookup service may be down). Check the proxy connection and check again.',
        values
      )
    case 'ipStabilityRotating':
      return t(
        'muyu.environmentCheck.guide.ipStabilityRotating',
        'Disable load balancing or URL-Test switching in your proxy app and pin a single static node, or bind a fixed dedicated proxy in network settings.',
        values
      )
    case 'ipStabilityDualStack':
      return t(
        'muyu.environmentCheck.guide.ipStabilityDualStack',
        'Disable IPv6 on the proxy node (or force IPv4-only egress) so connections stop alternating between IPv4 and IPv6 addresses.',
        values
      )
    case 'ipStabilityCountryJump':
      return t(
        'muyu.environmentCheck.guide.ipStabilityCountryJump',
        'Stay on a fixed node in one region while using AI services. After switching to a stable node you can reset the IP stability history in network settings.',
        values
      )
    case 'ipStabilityFrequent':
      return t(
        'muyu.environmentCheck.guide.ipStabilityFrequent',
        'Avoid switching nodes or using rotating networks. Once a single static node is pinned you can reset the IP stability history in network settings.',
        values
      )
    case 'ipStabilityUnavailable':
      return t(
        'muyu.environmentCheck.guide.ipStabilityUnavailable',
        'Consecutive connection sampling could not read the exit IP. Check the proxy connection and try again.',
        values
      )
  }
}

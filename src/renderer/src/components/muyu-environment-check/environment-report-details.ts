import type { useTranslate } from '@/i18n/use-translate'
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentCheckReport
} from '../../../../shared/muyu/environment-check/environment-check-types'
export function itemDetail(
  report: MuyuEnvironmentCheckReport,
  item: MuyuEnvironmentCheckItem,
  t: ReturnType<typeof useTranslate>
): string | null {
  const proxyIp = report.proxyIp
  switch (item.id) {
    case 'proxy-ip':
      if (!proxyIp) {
        return null
      }
      return [proxyIp.ip, proxyIp.countryName ?? proxyIp.countryCode, proxyIp.isp]
        .filter(Boolean)
        .join(' · ')
    case 'timezone':
      return t('muyu.environmentCheck.detail.compare', 'Local: {{local}} · Proxy IP: {{ip}}', {
        local: report.local.timezone ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable'),
        ip: proxyIp?.timezone ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable')
      })
    case 'location-match':
      return t('muyu.environmentCheck.detail.compare', 'Local: {{local}} · Proxy IP: {{ip}}', {
        local:
          report.local.regionCode ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable'),
        ip: proxyIp?.countryCode ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable')
      })
    case 'system-language':
      return t('muyu.environmentCheck.detail.compare', 'Local: {{local}} · Proxy IP: {{ip}}', {
        local:
          report.local.systemLanguage ??
          report.local.systemLocale ??
          t('muyu.environmentCheck.unavailableValue', 'Unavailable'),
        ip: proxyIp?.countryCode ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable')
      })
    case 'ai-connectivity': {
      const endpoints = report.aiConnectivity?.endpoints ?? []
      if (endpoints.length === 0) {
        return null
      }
      const passed = endpoints.filter((endpoint) => endpoint.status === 'reachable').length
      const summary = endpoints
        .map(
          (endpoint) =>
            `${endpoint.label} ${endpoint.httpStatus ?? ''} ${endpoint.latencyMs === null ? '' : `${endpoint.latencyMs} ms`}: ${
              endpoint.status === 'reachable'
                ? t('muyu.environmentCheck.aiStatus.reachable', 'Reachable')
                : endpoint.status === 'region-blocked'
                  ? t('muyu.environmentCheck.aiStatus.regionBlocked', 'Region blocked')
                  : t('muyu.environmentCheck.aiStatus.unreachable', 'Unreachable')
            }`
        )
        .join(' · ')
      return `${t(
        'muyu.environmentCheck.detail.aiAnonymous',
        'Anonymous connectivity probe · no user credentials or account data'
      )} · ${passed}/${endpoints.length} · ${summary}${report.local.shellDotfileConflicts?.length ? ` · ${report.local.shellDotfileConflicts.join(', ')}` : ''}`
    }
    case 'dns-leak': {
      const resolvers = report.dnsLeak?.resolvers ?? []
      if (resolvers.length === 0) {
        return report.dnsLeak?.dohCountryCode ?? null
      }
      return resolvers
        .slice(0, 4)
        .map(
          (resolver) => `${resolver.ip}${resolver.countryCode ? ` (${resolver.countryCode})` : ''}`
        )
        .join(' · ')
    }
    case 'ip-stability': {
      const stability = report.ipStability
      if (!stability) {
        return null
      }
      const since = stability.currentIpStableSince ?? stability.currentIpSince
      const minutes =
        since == null ? null : Math.max(0, Math.floor((stability.updatedAt - since) / 60_000))
      const duration =
        minutes == null
          ? null
          : minutes >= 60
            ? t(
                'muyu.environmentCheck.stableHours',
                'Current IP stable for {{hours}} h {{minutes}} min',
                { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
              )
            : t('muyu.environmentCheck.stableMinutes', 'Current IP stable for {{minutes}} min', {
                minutes
              })
      return [stability.currentIp, stability.currentCountryCode, duration]
        .filter(Boolean)
        .join(' · ')
    }
    case 'location-services':
      return report.local.locationServicesState === 'enabled'
        ? t('muyu.environmentCheck.state.enabled', 'Location services are on')
        : report.local.locationServicesState === 'disabled'
          ? t('muyu.environmentCheck.state.disabled', 'Location services are off')
          : t('muyu.environmentCheck.unavailableValue', 'Unavailable')
  }
}

export function diagnosticText(report: MuyuEnvironmentCheckReport): string {
  return JSON.stringify(
    {
      app: 'Tavro',
      checkedAt: report.checkedAt,
      route: report.route.kind,
      items: report.items.map(({ id, status, reason }) => ({ id, status, reason })),
      endpoints: report.aiConnectivity?.endpoints.map(({ id, status, httpStatus, latencyMs }) => ({
        id,
        status,
        httpStatus,
        latencyMs
      }))
    },
    null,
    2
  )
}

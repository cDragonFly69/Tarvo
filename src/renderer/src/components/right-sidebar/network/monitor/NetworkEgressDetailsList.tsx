import type {
  NetworkEgress,
  NetworkEgressNetworkType
} from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatTimezoneLocalTime, MASKED_IP_PLACEHOLDER } from './network-monitor-format'

function networkTypeLabel(
  networkType: NetworkEgressNetworkType | undefined,
  t: ReturnType<typeof useTranslate>
): string {
  switch (networkType) {
    case 'isp':
      return t('components.rightSidebar.network.networkTypeIsp', 'Broadband or mobile ISP')
    case 'hosting':
      return t('components.rightSidebar.network.networkTypeHosting', 'Data center')
    case 'business':
      return t('components.rightSidebar.network.networkTypeBusiness', 'Business network')
    case 'education':
      return t('components.rightSidebar.network.networkTypeEducation', 'Education network')
    case 'government':
      return t('components.rightSidebar.network.networkTypeGovernment', 'Government network')
    case 'banking':
      return t('components.rightSidebar.network.networkTypeBanking', 'Financial network')
    default:
      return t('components.rightSidebar.network.detailUnknown', 'Unknown')
  }
}

function abuseItemLabel(code: string, t: ReturnType<typeof useTranslate>): string {
  switch (code) {
    case 'abuser':
      return t('components.rightSidebar.network.abuseAbuser', 'Abuse history')
    case 'tor':
      return t('components.rightSidebar.network.abuseTor', 'Tor exit node')
    case 'bogon':
      return t('components.rightSidebar.network.abuseBogon', 'Reserved address')
    case 'crawler':
      return t('components.rightSidebar.network.abuseCrawler', 'Crawler node')
    default:
      return code
  }
}

export function NetworkEgressDetailsList({
  egress,
  now,
  ipMasked,
  actualLocationDisplay,
  registeredCountryLabel,
  isBroadcastIp,
  carrierLabel
}: {
  egress: NetworkEgress | null
  now: number
  ipMasked: boolean
  actualLocationDisplay: string
  registeredCountryLabel: string
  isBroadcastIp: boolean
  carrierLabel: string
}): React.JSX.Element {
  const t = useTranslate()
  const unknownLabel = t('components.rightSidebar.network.detailUnknown', 'Unknown')
  const noneLabel = t('components.rightSidebar.network.detailNone', 'None')
  const localTimeText = formatTimezoneLocalTime(egress?.timezone, now)
  const abuseEntries = egress?.abuseList?.filter(Boolean) ?? []
  const abuseText =
    abuseEntries.length > 0
      ? abuseEntries
          .map((item) => abuseItemLabel(item, t))
          .join(t('components.rightSidebar.network.abuseListSeparator', ', '))
      : noneLabel
  const routeCidrDisplay = ipMasked ? MASKED_IP_PLACEHOLDER : egress?.routeCidr || unknownLabel

  return (
    <div
      className="mt-1.5 border-t border-border/60 pt-2 text-[11px] leading-4"
      data-network-details-panel=""
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5">
        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailActualLocation', 'Actual location')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-words text-right',
            egress ? 'text-foreground' : 'text-muted-foreground'
          )}
          data-network-detail-location=""
        >
          {actualLocationDisplay}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailRegisteredRegion', 'Registered in')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-words text-right',
            registeredCountryLabel ? 'text-foreground' : 'text-muted-foreground'
          )}
          data-network-detail-registered=""
        >
          <span>{registeredCountryLabel || unknownLabel}</span>
          {registeredCountryLabel && isBroadcastIp && (
            <span
              className="ml-1.5 inline-flex items-center rounded bg-amber-500/15 px-1 py-0.5 text-[10px] font-medium leading-3 text-amber-600 dark:text-amber-400"
              data-network-detail-broadcast-tag=""
            >
              {t('components.rightSidebar.network.broadcastTag', 'Broadcast')}
            </span>
          )}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailCarrier', 'Carrier')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-words text-right',
            carrierLabel ? 'text-foreground' : 'text-muted-foreground'
          )}
          data-network-detail-carrier=""
        >
          {carrierLabel || unknownLabel}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailCarrierDomain', 'Carrier website')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-all text-right',
            egress?.carrierDomain ? 'text-foreground' : 'text-muted-foreground'
          )}
          data-network-detail-domain=""
        >
          {egress?.carrierDomain || unknownLabel}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailNetworkType', 'Network type')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-words text-right',
            egress?.networkType && egress.networkType !== 'unknown'
              ? 'text-foreground'
              : 'text-muted-foreground'
          )}
          data-network-detail-type=""
        >
          {networkTypeLabel(egress?.networkType, t)}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailAsn', 'Network number')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-words text-right',
            egress?.asn ? 'text-foreground' : 'text-muted-foreground'
          )}
          data-network-detail-asn=""
        >
          <span className={cn('block', egress?.asn && 'font-mono tabular-nums')}>
            {egress?.asn || unknownLabel}
          </span>
          {egress?.asn && egress?.asnOrg && (
            <span className="block text-[10px] leading-3.5 text-muted-foreground">
              {egress.asnOrg}
            </span>
          )}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailRouteCidr', 'Address range')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-all text-right',
            ipMasked || egress?.routeCidr
              ? 'font-mono text-foreground tabular-nums'
              : 'text-muted-foreground'
          )}
          data-network-detail-cidr=""
        >
          {routeCidrDisplay}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailHostname', 'Hostname')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-all text-right',
            egress?.hostname ? 'font-mono text-foreground' : 'text-muted-foreground'
          )}
          data-network-detail-hostname=""
        >
          {egress?.hostname || unknownLabel}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailLocalTime', 'Local time')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-words text-right tabular-nums',
            localTimeText ? 'text-foreground' : 'text-muted-foreground'
          )}
          data-network-detail-localtime=""
        >
          {localTimeText ?? unknownLabel}
        </dd>

        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.detailAbuseList', 'Abuse list')}
        </dt>
        <dd
          className={cn(
            'min-w-0 break-words text-right',
            abuseEntries.length > 0
              ? 'font-medium text-amber-600 dark:text-amber-400'
              : 'text-muted-foreground'
          )}
          data-network-detail-abuse=""
        >
          {abuseText}
        </dd>
      </dl>
    </div>
  )
}

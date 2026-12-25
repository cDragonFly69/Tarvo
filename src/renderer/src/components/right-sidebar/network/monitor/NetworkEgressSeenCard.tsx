import { Check, ChevronRight, Copy, Eye, EyeOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type {
  NetworkEgressNetworkType,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  formatTimezoneLocalTime,
  MASKED_IP_PLACEHOLDER,
  maskIpAddress
} from './network-monitor-format'
import { formatEgressLocation } from './network-monitor-presentation'

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await window.api?.ui?.writeClipboardText?.(text)
    return
  } catch {
    // Fall back to the web clipboard API when the Electron bridge is absent.
  }
  await navigator.clipboard?.writeText(text)
}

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

export function NetworkEgressSeenCard({
  snapshot,
  now,
  ipMasked,
  onToggleMask
}: {
  snapshot: NetworkMonitorSnapshot
  now: number
  ipMasked: boolean
  onToggleMask: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [ipCopied, setIpCopied] = useState(false)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { egress } = snapshot

  useEffect(
    () => () => {
      if (copiedTimer.current) {
        clearTimeout(copiedTimer.current)
      }
    },
    []
  )

  const displayedIp = egress?.ip ? (ipMasked ? maskIpAddress(egress.ip) : egress.ip) : ''
  const locationLine =
    formatEgressLocation(egress) ??
    (egress
      ? t('components.rightSidebar.network.gradeLine', '{{country}}, grade {{grade}}', {
          country: egress.countryName,
          grade: egress.grade
        })
      : t('components.rightSidebar.network.pendingCheck', 'Waiting for a check'))
  const carrierLabel = egress?.carrierName || egress?.org || egress?.isp || ''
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

  const handleCopyIp = (): void => {
    if (!egress?.ip) {
      return
    }
    void copyTextToClipboard(egress.ip)
      .then(() => {
        setIpCopied(true)
        if (copiedTimer.current) {
          clearTimeout(copiedTimer.current)
        }
        copiedTimer.current = setTimeout(() => setIpCopied(false), 1600)
      })
      .catch(() => {})
  }

  return (
    <div
      className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-2 dark:bg-muted/20"
      data-network-seen-card=""
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] leading-4 text-muted-foreground">
          {t('components.rightSidebar.network.seenBySites', 'Sites see')}
        </span>
        {egress?.ipTypeLabel && (
          <span
            className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium leading-3 text-muted-foreground"
            data-network-ip-type-badge=""
          >
            {egress.ipTypeLabel}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <span
          className="min-w-0 truncate font-mono text-[17px] font-semibold leading-6 tracking-tight text-foreground tabular-nums"
          data-network-egress-ip=""
        >
          {displayedIp || '--'}
        </span>
        {egress?.ip && (
          <>
            <button
              type="button"
              onClick={handleCopyIp}
              data-network-copy-ip=""
              aria-label={
                ipCopied
                  ? t('components.rightSidebar.network.ipCopied', 'IP copied')
                  : t('components.rightSidebar.network.copyIp', 'Copy IP')
              }
              title={
                ipCopied
                  ? t('components.rightSidebar.network.ipCopied', 'IP copied')
                  : t('components.rightSidebar.network.copyIp', 'Copy IP')
              }
              className={cn(
                'inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                ipCopied && 'text-emerald-600 dark:text-emerald-400'
              )}
            >
              {ipCopied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
            </button>
            <button
              type="button"
              onClick={onToggleMask}
              aria-pressed={ipMasked}
              data-network-mask-ip=""
              aria-label={
                ipMasked
                  ? t('components.rightSidebar.network.showIp', 'Show IP')
                  : t('components.rightSidebar.network.hideIp', 'Hide IP')
              }
              title={
                ipMasked
                  ? t('components.rightSidebar.network.showIp', 'Show IP')
                  : t('components.rightSidebar.network.hideIp', 'Hide IP')
              }
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {ipMasked ? <EyeOff size={12} aria-hidden /> : <Eye size={12} aria-hidden />}
            </button>
          </>
        )}
      </div>

      <div
        className="truncate text-[11px] leading-4 text-muted-foreground"
        data-network-egress-location=""
      >
        {locationLine}
      </div>

      <div className="mt-0.5 flex items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          aria-expanded={detailsOpen}
          data-network-details-toggle=""
          onClick={() => setDetailsOpen((open) => !open)}
          className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{t('components.rightSidebar.network.networkDetails', 'Network details')}</span>
          <ChevronRight
            size={12}
            aria-hidden
            className={cn('transition-transform duration-150', detailsOpen && 'rotate-90')}
          />
        </button>
        {!detailsOpen && carrierLabel && (
          <span
            className="min-w-0 truncate text-right text-[11px] text-muted-foreground/80"
            data-network-egress-org=""
            title={carrierLabel}
          >
            {carrierLabel}
          </span>
        )}
      </div>

      {detailsOpen && (
        <div
          className="mt-1.5 border-t border-border/60 pt-2 text-[11px] leading-4"
          data-network-details-panel=""
        >
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5">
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
      )}
    </div>
  )
}

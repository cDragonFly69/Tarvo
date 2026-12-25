import { Check, ChevronRight, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { NetworkMonitorSnapshot } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatRegionWithCode, maskIpAddress } from './network-monitor-format'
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

export function NetworkEgressSeenCard({
  snapshot,
  refreshing,
  ipMasked,
  onToggleMask,
  onRefresh
}: {
  snapshot: NetworkMonitorSnapshot
  refreshing: boolean
  ipMasked: boolean
  onToggleMask: () => void
  onRefresh: () => void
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
  const orgLabel = egress?.org || egress?.isp || ''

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
        {orgLabel && (
          <span
            className="min-w-0 truncate text-right text-[11px] text-muted-foreground/80"
            data-network-egress-org=""
            title={orgLabel}
          >
            {orgLabel}
          </span>
        )}
      </div>

      {detailsOpen && (
        <div
          className="mt-1.5 flex flex-col gap-1.5 border-t border-border/60 pt-2 text-[11px]"
          data-network-details-panel=""
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1">
            <dt className="text-muted-foreground">
              {t('components.rightSidebar.network.detailProxyClient', 'Proxy client')}
            </dt>
            <dd className="min-w-0 truncate text-foreground">{snapshot.proxyClientName}</dd>
            {egress && (
              <>
                <dt className="text-muted-foreground">
                  {t('components.rightSidebar.network.detailGrade', 'Grade')}
                </dt>
                <dd className="min-w-0 truncate font-medium text-foreground">
                  {egress.grade} · {egress.ipTypeLabel}
                </dd>
                <dt className="text-muted-foreground">
                  {t('components.rightSidebar.network.detailRegion', 'Region')}
                </dt>
                <dd className="min-w-0 truncate text-foreground">
                  {formatRegionWithCode(egress.countryCode)}
                  {egress.city ? ` · ${egress.city}` : ''}
                </dd>
                {egress.asn && (
                  <>
                    <dt className="text-muted-foreground">ASN</dt>
                    <dd className="min-w-0 truncate font-mono text-foreground">{egress.asn}</dd>
                  </>
                )}
                {(egress.org || egress.isp) && (
                  <>
                    <dt className="text-muted-foreground">
                      {t('components.rightSidebar.network.detailOrg', 'Provider')}
                    </dt>
                    <dd className="min-w-0 break-words text-foreground">
                      {egress.org || egress.isp}
                    </dd>
                  </>
                )}
              </>
            )}
          </dl>
          <div className="flex justify-end pt-0.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              data-network-details-refresh=""
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] text-foreground/80 transition-colors hover:bg-accent disabled:opacity-60"
            >
              <RefreshCw size={11} className={cn(refreshing && 'animate-spin')} aria-hidden />
              {t('components.rightSidebar.network.refreshEgress', 'Refresh exit check')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

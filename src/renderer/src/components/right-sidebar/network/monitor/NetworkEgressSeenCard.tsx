import { Check, ChevronRight, Copy, Eye, EyeOff, MapPin } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { NetworkEgress } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { NetworkDotGlobe } from './NetworkDotGlobe'
import { NetworkEgressDetailsList } from './NetworkEgressDetailsList'
import { maskIpAddress, regionNameFromCode } from './network-monitor-format'
import { formatEgressLocation } from './network-monitor-presentation'
import type { NetworkEgressFreshness } from './network-monitor-state'

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    if (window.api?.ui?.writeClipboardText) {
      await window.api.ui.writeClipboardText(text)
      return
    }
  } catch {
    // Fall back to the web clipboard API when the Electron bridge is absent.
  }
  if (!navigator.clipboard?.writeText) {
    throw new Error('Clipboard unavailable')
  }
  await navigator.clipboard.writeText(text)
}

export function NetworkEgressSeenCard({
  egress,
  freshness,
  now,
  ipMasked,
  onToggleMask
}: {
  egress: NetworkEgress | null
  freshness: NetworkEgressFreshness
  now: number
  ipMasked: boolean
  onToggleMask: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (copiedTimer.current) {
        clearTimeout(copiedTimer.current)
      }
    },
    []
  )

  const displayedIp = egress?.ip ? (ipMasked ? maskIpAddress(egress.ip) : egress.ip) : ''
  const isLongIp = displayedIp.length > 18
  const unknownLabel = t('components.rightSidebar.network.detailUnknown', 'Unknown')
  const formattedLocation = formatEgressLocation(egress)
  const locationSummary = formattedLocation
    ? egress?.ipTypeLabel && egress.ipTypeLabel !== '未知类型'
      ? `${formattedLocation} · ${egress.ipTypeLabel}`
      : formattedLocation
    : egress
      ? egress.ipTypeLabel && egress.ipTypeLabel !== '未知类型'
        ? `${egress.countryName} · ${egress.ipTypeLabel}`
        : t('components.rightSidebar.network.gradeLine', '{{country}}, grade {{grade}}', {
            country: egress.countryName,
            grade: egress.grade
          })
      : t('components.rightSidebar.network.pendingCheck', 'Waiting for a check')

  const carrierLabel = egress?.carrierName || egress?.org || egress?.isp || ''
  const registeredCountryLabel =
    egress?.registeredCountryName?.trim() ||
    (egress?.registeredCountryCode ? regionNameFromCode(egress.registeredCountryCode) : '')
  const isBroadcastIp =
    typeof egress?.isBroadcastIp === 'boolean'
      ? egress.isBroadcastIp
      : Boolean(
          egress?.registeredCountryCode &&
          egress?.countryCode &&
          egress.registeredCountryCode.trim().toUpperCase() !==
            egress.countryCode.trim().toUpperCase()
        )
  const actualLocationDisplay = formattedLocation ?? (egress?.countryName || unknownLabel)

  const ipHeading =
    freshness === 'last-known'
      ? t('components.rightSidebar.network.lastExitIp', 'Last exit IP')
      : t('components.rightSidebar.network.currentExitIp', 'Current exit IP')

  const handleCopyIp = (): void => {
    if (!egress?.ip) {
      return
    }
    void copyTextToClipboard(egress.ip)
      .then(() => {
        setCopyState('copied')
        if (copiedTimer.current) {
          clearTimeout(copiedTimer.current)
        }
        copiedTimer.current = setTimeout(() => setCopyState('idle'), 1200)
      })
      .catch(() => {
        setCopyState('failed')
        if (copiedTimer.current) {
          clearTimeout(copiedTimer.current)
        }
        copiedTimer.current = setTimeout(() => setCopyState('idle'), 1800)
      })
  }

  return (
    <div className="flex flex-col py-2" data-network-seen-card="" data-egress-freshness={freshness}>
      <div className="relative flex items-center justify-between gap-2">
        <div className="z-10 flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <span
              className="text-[12px] leading-4 text-[var(--network-text-secondary)]"
              data-network-ip-heading=""
            >
              {ipHeading}
            </span>
            {egress?.ipTypeLabel && (
              <span className="sr-only" data-network-ip-type-badge="">
                {egress.ipTypeLabel}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
            <span
              className={cn(
                'font-semibold tracking-[-0.02em] text-[var(--network-text-primary)] tabular-nums',
                isLongIp
                  ? 'min-w-0 break-all text-[17px] leading-[22px]'
                  : 'whitespace-nowrap text-[20px] leading-[26px] @[340px]:text-[22px] @[340px]:leading-[28px] @[375px]:text-[24px] @[375px]:leading-[30px]'
              )}
              data-network-egress-ip=""
            >
              {displayedIp || '—'}
            </span>
            {egress?.ip && (
              <span className="inline-flex shrink-0 items-center">
                <button
                  type="button"
                  onClick={handleCopyIp}
                  data-network-copy-ip=""
                  aria-label={
                    copyState === 'copied'
                      ? t('components.rightSidebar.network.ipCopied', 'IP copied')
                      : copyState === 'failed'
                        ? t('components.rightSidebar.network.copyFailed', 'Copy failed')
                        : t('components.rightSidebar.network.copyIp', 'Copy IP')
                  }
                  title={
                    copyState === 'copied'
                      ? t('components.rightSidebar.network.ipCopied', 'IP copied')
                      : copyState === 'failed'
                        ? t('components.rightSidebar.network.copyFailed', 'Copy failed')
                        : t('components.rightSidebar.network.copyIp', 'Copy IP')
                  }
                  className={cn(
                    'inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    copyState === 'copied' && 'text-[var(--network-status-ok-text)]',
                    copyState === 'failed' && 'text-destructive'
                  )}
                >
                  {copyState === 'copied' ? (
                    <Check size={14} aria-hidden />
                  ) : (
                    <Copy size={14} aria-hidden />
                  )}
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
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {ipMasked ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                </button>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setDetailsOpen((open) => !open)}
            aria-expanded={detailsOpen}
            data-network-details-toggle=""
            className="group -ml-1 inline-flex min-h-7 max-w-full items-center gap-1 rounded-[7px] px-1 py-0.5 text-left text-[12px] leading-4 text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MapPin size={12.5} className="shrink-0 opacity-75" aria-hidden />
            <span className="min-w-0 truncate" data-network-egress-location="">
              {ipMasked && egress
                ? t('components.rightSidebar.network.networkDetails', 'Network details')
                : locationSummary}
            </span>
            <ChevronRight
              size={12.5}
              className={cn(
                'shrink-0 opacity-70 transition-transform duration-160 motion-reduce:transition-none',
                detailsOpen && 'rotate-90'
              )}
              aria-hidden
            />
          </button>

          {registeredCountryLabel && isBroadcastIp && !ipMasked && (
            <div
              className="truncate text-[11.5px] leading-4 text-[var(--network-warn-text)]"
              data-network-egress-registered=""
              data-network-broadcast="true"
            >
              {t(
                'components.rightSidebar.network.registeredBroadcast',
                'Registered: {{country}} · Broadcast',
                { country: registeredCountryLabel }
              )}
            </div>
          )}
          {registeredCountryLabel && !isBroadcastIp && !ipMasked && (
            <span
              className="sr-only"
              data-network-egress-registered=""
              data-network-broadcast="false"
            >
              {t(
                'components.rightSidebar.network.registeredNative',
                'Registered: {{country}} · Native',
                { country: registeredCountryLabel }
              )}
            </span>
          )}
        </div>

        {!isLongIp && (
          <NetworkDotGlobe
            egress={egress}
            freshness={freshness}
            ipMasked={ipMasked}
            width={106}
            height={100}
            className="-mr-3.5 shrink-0"
          />
        )}
      </div>

      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
          detailsOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        )}
      >
        <div className="overflow-hidden">
          {detailsOpen && (
            <NetworkEgressDetailsList
              egress={egress}
              now={now}
              ipMasked={ipMasked}
              actualLocationDisplay={actualLocationDisplay}
              registeredCountryLabel={registeredCountryLabel}
              isBroadcastIp={isBroadcastIp}
              carrierLabel={carrierLabel}
            />
          )}
        </div>
      </div>
    </div>
  )
}

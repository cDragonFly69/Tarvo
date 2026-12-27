import { Globe, Shield } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type {
  NetworkEgressStatus,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import type { ShieldVmMemoryReclaim } from '../../../../../../shared/security/shield-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatDownloadRate, maskIpAddress } from './network-monitor-format'
import {
  egressStatusOf,
  stableDuration,
  summaryResponseLatencyMs,
  type StableDuration
} from './network-monitor-presentation'
import { NetworkEgressSeenCard } from './NetworkEgressSeenCard'
import { NetworkStrictProxyControl } from './NetworkStrictProxyControl'

const SIGNAL_HEIGHTS = [4, 7, 10, 14] as const

const STATUS_BAR: Record<NetworkEgressStatus, string> = {
  'region-changed': 'bg-amber-500',
  normal: 'bg-emerald-500',
  direct: 'bg-muted-foreground/45',
  offline: 'bg-muted-foreground/35'
}

const STATUS_TITLE: Record<NetworkEgressStatus, string> = {
  'region-changed': 'text-amber-600 dark:text-amber-400',
  normal: 'text-emerald-600 dark:text-emerald-400',
  direct: 'text-foreground',
  offline: 'text-foreground'
}

function memoryNeedsNotice(reclaim: ShieldVmMemoryReclaim | undefined): boolean {
  return Boolean(reclaim && (reclaim.state !== 'idle' || reclaim.reason))
}

const SAFE_PNG_DATA_URL_PREFIX = 'data:image/png;base64,'
const MAX_PNG_DATA_URL_LENGTH = 200_000
const STRICT_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/
const GENERIC_PROXY_CLIENT_NAMES = new Set(['系统直连', '系统代理', '本机代理'])

function isSafeProxyAppIconDataUrl(value: string | undefined): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(SAFE_PNG_DATA_URL_PREFIX) &&
    value.length > SAFE_PNG_DATA_URL_PREFIX.length &&
    value.length <= MAX_PNG_DATA_URL_LENGTH &&
    STRICT_BASE64_PATTERN.test(value.slice(SAFE_PNG_DATA_URL_PREFIX.length))
  )
}

function ProxyClientGlyph({
  clientName,
  status
}: {
  clientName: string
  status: NetworkEgressStatus
}): React.JSX.Element {
  const lower = clientName.trim().toLowerCase()
  if (lower.includes('flclash')) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M12.4 2.5C8.5 5.4 6 9.3 6 13.4c0 3.7 2.7 6.6 6.2 6.6 3.5 0 6.1-2.7 6.1-6.3 0-2.6-1.3-5.1-3.3-7.1-.2 1.7-1.1 3-2.3 3.7.4-2.8-.1-5.6-.3-7.8Z"
          fill="#2563eb"
        />
        <path
          d="M12.2 10.6c-1.5 1.3-2.4 2.8-2.4 4.5 0 1.6 1.1 2.9 2.5 2.9 1.5 0 2.6-1.2 2.6-2.8 0-1.6-1-3.2-2.7-4.6Z"
          fill="#60a5fa"
        />
      </svg>
    )
  }
  if (lower.includes('clash') || lower.includes('mihomo')) {
    return <Shield size={17} className="text-sky-600 dark:text-sky-400" aria-hidden />
  }
  const isProxy =
    status !== 'direct' && status !== 'offline' && lower !== '系统直连' && lower.length > 0
  return (
    <Globe
      size={17}
      className={isProxy ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}
      aria-hidden
    />
  )
}

function SignalBars({ status }: { status: NetworkEgressStatus }): React.JSX.Element {
  const color = STATUS_BAR[status]
  return (
    <span
      className="flex h-4 w-4 shrink-0 items-end justify-between"
      data-network-signal-bars=""
      aria-hidden
    >
      {SIGNAL_HEIGHTS.map((height) => (
        <span key={height} className={cn('w-[3px] rounded-[1px]', color)} style={{ height }} />
      ))}
    </span>
  )
}

function DurationText({
  duration,
  t
}: {
  duration: StableDuration
  t: ReturnType<typeof useTranslate>
}): React.JSX.Element {
  if (duration.kind === 'just-now') {
    return <>{t('components.rightSidebar.network.stableJustNow', 'Just now')}</>
  }
  if (duration.kind === 'minutes') {
    return (
      <>
        {t('components.rightSidebar.network.stableMinutes', '{{count}} min', {
          count: duration.count
        })}
      </>
    )
  }
  if (duration.kind === 'hours') {
    return (
      <>
        {duration.minutes > 0
          ? t('components.rightSidebar.network.stableHours', '{{hours}} h {{minutes}} m', {
              hours: duration.hours,
              minutes: duration.minutes
            })
          : t('components.rightSidebar.network.stableHoursOnly', '{{hours}} h', {
              hours: duration.hours
            })}
      </>
    )
  }
  if (duration.kind === 'days') {
    return (
      <>
        {t('components.rightSidebar.network.stableDays', '{{days}} d {{hours}} h', {
          days: duration.days,
          hours: duration.hours
        })}
      </>
    )
  }
  return <>{t('components.rightSidebar.network.pendingCheck', 'Waiting for a check')}</>
}

export function NetworkEgressCard({
  snapshot,
  refreshing,
  isolationEnabled,
  isolationBusy,
  isolationError,
  isolationSetup,
  memoryReclaim,
  memoryReclaimState,
  strictProxyEnabled,
  strictProxyUrl,
  strictProxyBusy,
  strictProxyError,
  proxyNodePinBar,
  onRefresh,
  onToggleIsolation,
  onToggleStrictProxy,
  onSaveStrictProxyUrl
}: {
  snapshot: NetworkMonitorSnapshot
  refreshing: boolean
  isolationEnabled: boolean
  isolationBusy?: boolean
  isolationError?: string | null
  isolationSetup?: ReactNode
  memoryReclaim?: ReactNode
  memoryReclaimState?: ShieldVmMemoryReclaim
  strictProxyEnabled?: boolean
  strictProxyUrl?: string
  strictProxyBusy?: boolean
  strictProxyError?: string | null
  proxyNodePinBar?: ReactNode
  onRefresh: () => void
  onToggleIsolation: (enabled: boolean) => void
  onToggleStrictProxy?: (enabled: boolean) => void
  onSaveStrictProxyUrl?: (url: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [ipMasked, setIpMasked] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const { egress } = snapshot
  const status = egressStatusOf(egress)

  const title =
    status === 'region-changed'
      ? t('components.rightSidebar.network.statusRegionChanged', 'Region changed')
      : status === 'normal'
        ? t('components.rightSidebar.network.statusNormal', 'Normal')
        : status === 'direct'
          ? t('components.rightSidebar.network.statusDirect', 'Direct')
          : t('components.rightSidebar.network.statusOffline', 'Not connected')

  const displayedIp = egress?.ip ? (ipMasked ? maskIpAddress(egress.ip) : egress.ip) : ''
  const responseMs = summaryResponseLatencyMs(snapshot)
  const downloadRate = formatDownloadRate(snapshot.downloadBytesPerSec)
  const effectiveNow = Math.max(now, snapshot.updatedAt || 0, egress?.ipStableSince || 0)
  const showMemory = settingsOpen || memoryNeedsNotice(memoryReclaimState)
  const hasRealProxyAppIcon = isSafeProxyAppIconDataUrl(snapshot.proxyAppIconDataUrl)
  const fallbackProxyClientName = snapshot.proxyClientName?.trim() ?? ''
  const proxyAppDisplayName =
    snapshot.proxyAppName?.trim() ||
    (fallbackProxyClientName && !GENERIC_PROXY_CLIENT_NAMES.has(fallbackProxyClientName)
      ? fallbackProxyClientName
      : '')
  const proxyIconTitle = proxyAppDisplayName
    ? t('components.rightSidebar.network.proxyAppTitle', 'Current proxy app: {{name}}', {
        name: proxyAppDisplayName
      })
    : t('components.rightSidebar.network.proxyAppDefaultTitle', 'Current proxy app')

  const isolationLabel = t(
    'components.rightSidebar.network.isolationFull',
    'Full isolation (separate virtual environment)'
  )
  const isolationHint = isolationBusy
    ? t('components.rightSidebar.network.isolationSaving', 'Saving…')
    : isolationEnabled
      ? t(
          'components.rightSidebar.network.isolationOnHint',
          'On. This chat and later ones run in a separate isolated environment.'
        )
      : t(
          'components.rightSidebar.network.isolationOffHint',
          'When on, chats run in a separate isolated environment.'
        )

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  return (
    <header className="flex shrink-0 flex-col gap-2.5 px-3 pt-2.5 pb-2" data-network-egress-card="">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          data-network-egress-status={status}
          title={t('components.rightSidebar.network.refreshEgress', 'Refresh exit check')}
          className="flex min-w-0 items-center gap-2.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
        >
          <span
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-lg border',
              hasRealProxyAppIcon
                ? 'border-border/50 bg-muted/35 p-0.5 dark:bg-muted/30'
                : 'border-border/60 bg-muted/50 dark:bg-muted/40'
            )}
            data-network-proxy-icon=""
            data-network-proxy-app-name={proxyAppDisplayName || undefined}
            title={proxyIconTitle}
          >
            {hasRealProxyAppIcon ? (
              <img
                src={snapshot.proxyAppIconDataUrl}
                alt={proxyIconTitle}
                className="block size-8 shrink-0 rounded-md object-contain"
                data-network-proxy-app-img=""
                draggable={false}
              />
            ) : (
              <ProxyClientGlyph
                clientName={snapshot.proxyAppName || snapshot.proxyClientName}
                status={status}
              />
            )}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span
                className={cn('block text-[13px] font-semibold leading-4', STATUS_TITLE[status])}
              >
                {title}
              </span>
              {strictProxyEnabled && (
                <span
                  data-network-strict-proxy-badge=""
                  className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-emerald-700 dark:text-emerald-300"
                >
                  {t('components.rightSidebar.network.strictProxyBadge', 'Proxy locked')}
                </span>
              )}
            </span>
            <span
              className="mt-0.5 block truncate font-mono text-[11px] leading-4 text-muted-foreground tabular-nums"
              data-network-egress-line=""
            >
              {displayedIp || snapshot.proxyClientName}
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-expanded={settingsOpen}
            data-network-settings-toggle=""
            onClick={() => setSettingsOpen((open) => !open)}
            className="shrink-0 rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-foreground/80 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('components.rightSidebar.network.settings', 'Settings')}
          </button>
          <SignalBars status={status} />
        </div>
      </div>

      <div
        className="grid grid-cols-3 divide-x divide-border/70 border-y border-border/70 py-1.5"
        data-network-metrics-strip=""
      >
        <div className="min-w-0 pr-2">
          <div className="truncate text-[10px] leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.metricResponse', 'Latency')}
          </div>
          <div
            className="truncate font-mono text-[12px] font-semibold leading-4 text-foreground tabular-nums"
            data-network-metric-response=""
          >
            {typeof responseMs === 'number' ? `${responseMs} ms` : '--'}
          </div>
        </div>
        <div className="min-w-0 px-2">
          <div className="truncate text-[10px] leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.metricDownload', 'Download')}
          </div>
          <div
            className="truncate font-mono text-[12px] font-semibold leading-4 text-foreground tabular-nums"
            data-network-metric-download=""
          >
            {downloadRate}
          </div>
        </div>
        <div className="min-w-0 pl-2">
          <div className="truncate text-[10px] leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.ipUnchanged', 'IP unchanged')}
          </div>
          <div
            className="truncate text-[12px] font-semibold leading-4 text-foreground tabular-nums"
            data-network-metric-stable=""
          >
            <DurationText duration={stableDuration(egress?.ipStableSince, effectiveNow)} t={t} />
          </div>
        </div>
      </div>

      <NetworkEgressSeenCard
        snapshot={snapshot}
        now={effectiveNow}
        ipMasked={ipMasked}
        onToggleMask={() => setIpMasked((masked) => !masked)}
      />

      {proxyNodePinBar}

      {settingsOpen && (
        <div
          className="flex flex-col gap-2.5 border-t border-border pt-2"
          data-network-settings-panel=""
        >
          {onToggleStrictProxy && (
            <NetworkStrictProxyControl
              enabled={Boolean(strictProxyEnabled)}
              proxyUrl={strictProxyUrl ?? ''}
              fallbackLabel={snapshot.proxyClientName}
              busy={strictProxyBusy}
              error={strictProxyError}
              onToggle={onToggleStrictProxy}
              onSaveUrl={onSaveStrictProxyUrl}
            />
          )}
          <label
            className={cn(
              'flex items-center justify-between gap-2 text-xs text-foreground',
              isolationBusy ? 'cursor-progress opacity-80' : 'cursor-pointer'
            )}
            data-network-isolation-row=""
          >
            <span className="flex min-w-0 flex-col">
              <span>{isolationLabel}</span>
              <span className="text-[11px] text-muted-foreground" data-network-isolation-hint="">
                {isolationHint}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label={isolationLabel}
              className="size-4 shrink-0 accent-primary"
              disabled={isolationBusy}
              checked={isolationEnabled}
              onChange={(event) => onToggleIsolation(event.currentTarget.checked)}
            />
          </label>
          {isolationError && (
            <span role="alert" className="text-[11px] text-destructive">
              {isolationError}
            </span>
          )}
        </div>
      )}
      {isolationSetup}
      {showMemory ? memoryReclaim : null}
    </header>
  )
}

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useNow } from '@/lib/window-activity/use-now'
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
import { NetworkClaudeGuardControl } from './NetworkClaudeGuardControl'
import { NetworkEgressSeenCard } from './NetworkEgressSeenCard'
import { ProxyClientGlyph, SignalBars } from './NetworkEgressStatusGlyphs'
import { NetworkEgressSettingsDrawer } from './NetworkEgressSettingsDrawer'

const STATUS_TITLE: Record<NetworkEgressStatus, string> = {
  'region-changed': 'text-amber-600 dark:text-amber-400',
  normal: 'text-status-success',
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
  claudeGuardEnabled = true,
  claudeGuardBusy,
  claudeGuardError,
  proxyNodePinBar,
  residueCleaner,
  onRefresh,
  onToggleIsolation,
  onToggleStrictProxy,
  onSaveStrictProxyUrl,
  onToggleClaudeGuard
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
  claudeGuardEnabled?: boolean
  claudeGuardBusy?: boolean
  claudeGuardError?: string | null
  proxyNodePinBar?: ReactNode
  residueCleaner?: ReactNode
  onRefresh: () => void
  onToggleIsolation: (enabled: boolean) => void
  onToggleStrictProxy?: (enabled: boolean) => void
  onSaveStrictProxyUrl?: (url: string) => void
  onToggleClaudeGuard?: (enabled: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [ipMasked, setIpMasked] = useState(false)
  const now = useNow(30_000)
  const settingsToggleRef = useRef<HTMLButtonElement | null>(null)
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), [])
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

  return (
    <header
      className="flex max-h-[65%] shrink-0 flex-col overflow-y-auto scrollbar-sleek [&>div]:shrink-0 [&>[data-network-proxy-node-pin-bar]]:mx-3.5 [&>[data-network-proxy-node-pin-bar]]:mb-2"
      data-network-egress-card=""
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          data-network-egress-status={status}
          title={t('components.rightSidebar.network.refreshEgress', 'Refresh exit check')}
          className="flex h-10 min-w-0 items-center gap-2.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
        >
          <span
            className="grid size-7 shrink-0 place-items-center rounded-md bg-muted"
            data-network-proxy-icon=""
            data-network-proxy-app-name={proxyAppDisplayName || undefined}
            title={proxyIconTitle}
          >
            {hasRealProxyAppIcon ? (
              <img
                src={snapshot.proxyAppIconDataUrl}
                alt={proxyIconTitle}
                className="block size-7 shrink-0 rounded-md object-contain"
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
                className={cn(
                  'block text-[13px] font-semibold leading-[18px]',
                  STATUS_TITLE[status]
                )}
              >
                {title}
              </span>
              {strictProxyEnabled && (
                <span
                  data-network-strict-proxy-badge=""
                  className="rounded bg-status-success-background px-1.5 py-0.5 text-2xs font-medium leading-none text-status-success"
                >
                  {t('components.rightSidebar.network.strictProxyBadge', 'Proxy locked')}
                </span>
              )}
            </span>
            <span
              className="block truncate text-xs leading-4 text-muted-foreground tabular-nums"
              data-network-egress-line=""
            >
              {displayedIp || snapshot.proxyClientName}
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <button
            ref={settingsToggleRef}
            type="button"
            aria-expanded={settingsOpen}
            data-network-settings-toggle=""
            onClick={() => setSettingsOpen((open) => !open)}
            className="shrink-0 rounded-md border border-border bg-card px-2 py-1 text-xs shadow-xs font-medium text-foreground/80 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('components.rightSidebar.network.settings', 'Settings')}
          </button>
          <SignalBars status={status} />
        </div>
      </div>

      <div
        className="@container grid grid-cols-[0.9fr_1fr_1.25fr] divide-x divide-border border-b border-border [&>div]:py-2 [&>div]:pr-1 [&>div]:pl-3 [&>div:first-child]:pl-3.5"
        data-network-metrics-strip=""
      >
        <div className="min-w-0">
          <div className="truncate text-2xs leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.metricResponse', 'Latency')}
          </div>
          <div
            className="truncate mt-0.5 text-[13px] font-semibold leading-[18px] text-foreground tabular-nums"
            data-network-metric-response=""
          >
            {typeof responseMs === 'number'
              ? t('components.rightSidebar.network.milliseconds', '{{value}} ms', {
                  value: responseMs
                })
              : '--'}
          </div>
        </div>
        <div className="min-w-0">
          <div className="truncate text-2xs leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.metricDownload', 'Download')}
          </div>
          <div
            className="truncate mt-0.5 text-[13px] font-semibold leading-[18px] text-foreground tabular-nums"
            data-network-metric-download=""
          >
            {downloadRate}
          </div>
        </div>
        <div className="min-w-0">
          <div className="truncate text-2xs leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.ipUnchanged', 'IP unchanged')}
          </div>
          <div
            className="truncate mt-0.5 text-[13px] font-semibold leading-[18px] text-foreground tabular-nums"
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

      <NetworkEgressSettingsDrawer
        open={settingsOpen}
        toggleRef={settingsToggleRef}
        onClose={handleCloseSettings}
        fallbackLabel={snapshot.proxyClientName}
        claudeGuardControl={
          onToggleClaudeGuard ? (
            <NetworkClaudeGuardControl
              enabled={claudeGuardEnabled}
              blockedCount={snapshot.totals.blocked}
              busy={claudeGuardBusy}
              error={claudeGuardError}
              onToggle={onToggleClaudeGuard}
            />
          ) : null
        }
        strictProxyEnabled={strictProxyEnabled}
        strictProxyUrl={strictProxyUrl}
        strictProxyBusy={strictProxyBusy}
        strictProxyError={strictProxyError}
        onToggleStrictProxy={onToggleStrictProxy}
        onSaveStrictProxyUrl={onSaveStrictProxyUrl}
        isolationLabel={isolationLabel}
        isolationHint={isolationHint}
        isolationEnabled={isolationEnabled}
        isolationBusy={isolationBusy}
        isolationError={isolationError}
        onToggleIsolation={onToggleIsolation}
        residueCleaner={residueCleaner}
      />
      {isolationSetup}
      {showMemory ? memoryReclaim : null}
    </header>
  )
}

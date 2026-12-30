import { Lock, Settings } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNow } from '@/lib/window-activity/use-now'
import type { NetworkMonitorSnapshot } from '../../../../../../shared/security/network-monitor-types'
import { isClaudeTelemetryDomain } from '../../../../../../shared/network/claude-telemetry-hosts'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { summaryResponseLatencyMs } from './network-monitor-presentation'
import { deriveNetworkSidebarState, type DerivedNetworkSidebarState } from './network-monitor-state'
import { NetworkClaudeGuardControl } from './NetworkClaudeGuardControl'
import { NetworkEgressSeenCard } from './NetworkEgressSeenCard'
import { ProxyClientGlyph, SignalBars } from './NetworkEgressStatusGlyphs'
import { NetworkEgressSettingsDrawer } from './NetworkEgressSettingsDrawer'
import { NetworkMetricsStrip } from './NetworkMetricsStrip'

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

export function NetworkEgressCard({
  snapshot,
  derived: explicitDerived,
  refreshing,
  showFullIp = true,
  onToggleShowFullIp,
  showLiveCurves = true,
  onToggleShowLiveCurves,
  onOpenBlockedHistory,
  alertBanner,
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
  onToggleStrictProxy,
  onSaveStrictProxyUrl,
  onToggleClaudeGuard
}: {
  snapshot: NetworkMonitorSnapshot
  derived?: DerivedNetworkSidebarState
  refreshing: boolean
  showFullIp?: boolean
  onToggleShowFullIp?: (show: boolean) => void
  showLiveCurves?: boolean
  onToggleShowLiveCurves?: (show: boolean) => void
  onOpenBlockedHistory?: () => void
  alertBanner?: ReactNode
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
  onToggleStrictProxy?: (enabled: boolean) => void
  onSaveStrictProxyUrl?: (url: string) => void
  onToggleClaudeGuard?: (enabled: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [localShowFullIp, setLocalShowFullIp] = useState(showFullIp)
  const [localShowLiveCurves, setLocalShowLiveCurves] = useState(showLiveCurves)
  const [recoveryPulseKey, setRecoveryPulseKey] = useState(0)
  const derived =
    explicitDerived ??
    deriveNetworkSidebarState({
      snapshot,
      lastKnownEgress: snapshot.egress,
      initialLoading: false,
      strictProxyEnabled: Boolean(strictProxyEnabled),
      strictProxyUrl: strictProxyUrl ?? '',
      proxyGuard: null,
      alerts: []
    })
  const effectiveShowFullIp = onToggleShowFullIp ? showFullIp : localShowFullIp
  const handleToggleShowFullIp = onToggleShowFullIp ?? setLocalShowFullIp
  const effectiveShowLiveCurves = onToggleShowLiveCurves ? showLiveCurves : localShowLiveCurves
  const handleToggleShowLiveCurves = onToggleShowLiveCurves ?? setLocalShowLiveCurves
  const prevConnectivityRef = useRef(derived.connectivity)
  const now = useNow(30_000)
  const settingsToggleRef = useRef<HTMLButtonElement | null>(null)
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), [])

  useEffect(() => {
    const prev = prevConnectivityRef.current
    prevConnectivityRef.current = derived.connectivity
    if (
      derived.connectivity === 'connected' &&
      (prev === 'unavailable' || prev === 'partial-restricted' || prev === 'region-changed')
    ) {
      setRecoveryPulseKey((k) => k + 1)
    }
  }, [derived.connectivity])

  const { connectivity, egressStatus, effectiveEgress, egressFreshness, metricsValid } = derived
  const ipMasked = !effectiveShowFullIp

  const statusTitle =
    connectivity === 'checking'
      ? t('components.rightSidebar.network.statusChecking', 'Checking')
      : connectivity === 'connected'
        ? t('components.rightSidebar.network.statusConnected', 'Proxy connected')
        : connectivity === 'partial-restricted'
          ? derived.isClaudeBlocked
            ? t('components.rightSidebar.network.statusClaudePaused', 'Claude requests paused')
            : t('components.rightSidebar.network.statusPartialRestricted', 'Some apps restricted')
          : connectivity === 'unavailable'
            ? t('components.rightSidebar.network.statusUnavailable', 'Proxy unavailable')
            : connectivity === 'region-changed'
              ? t('components.rightSidebar.network.statusRegionChanged', 'Region changed')
              : t('components.rightSidebar.network.statusDirectMode', 'Direct mode')

  const dotTone =
    connectivity === 'connected'
      ? 'ok'
      : connectivity === 'partial-restricted' ||
          connectivity === 'unavailable' ||
          connectivity === 'region-changed'
        ? 'warn'
        : 'neutral'

  const responseMs = metricsValid ? summaryResponseLatencyMs(snapshot) : null
  const effectiveNow = Math.max(now, snapshot.updatedAt || 0, effectiveEgress?.ipStableSince || 0)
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

  return (
    <header
      className="flex shrink-0 flex-col bg-[var(--network-surface)] px-5 @max-[335px]:px-3.5"
      data-network-egress-card=""
      data-network-connectivity={connectivity}
    >
      <div className="flex min-h-[46px] items-center justify-between gap-2 pt-3 pb-1.5">
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          data-network-egress-status={egressStatus}
          title={t('components.rightSidebar.network.refreshEgress', 'Refresh exit check')}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-[7px] text-left transition-opacity duration-120 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
        >
          <span className="relative grid size-[17px] shrink-0 place-items-center" aria-hidden>
            <span
              className={cn(
                'absolute inset-0 rounded-full opacity-20',
                dotTone === 'ok'
                  ? 'bg-[var(--network-status-ok-dot)]'
                  : dotTone === 'warn'
                    ? 'bg-[var(--network-warn-dot)]'
                    : 'bg-[var(--network-text-muted)]'
              )}
            />
            {recoveryPulseKey > 0 && dotTone === 'ok' && (
              <span
                key={recoveryPulseKey}
                className="network-status-pulse-once absolute inset-0 rounded-full border border-[var(--network-status-ok-dot)]"
              />
            )}
            <span
              className={cn(
                'relative size-[8.5px] rounded-full',
                dotTone === 'ok'
                  ? 'bg-[var(--network-status-ok-dot)]'
                  : dotTone === 'warn'
                    ? 'bg-[var(--network-warn-dot)]'
                    : 'bg-[var(--network-text-muted)]'
              )}
            />
          </span>

          <span className="min-w-0 break-words text-left text-base font-semibold leading-5 text-[var(--network-text-primary)]">
            {statusTitle}
          </span>

          {strictProxyEnabled && (
            <span
              data-network-strict-proxy-badge=""
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--network-hover)] px-1.5 py-1 text-2xs font-medium leading-3 text-[var(--network-text-secondary)]"
            >
              <Lock size={9.5} aria-hidden />
              <span>{t('components.rightSidebar.network.strictProxyBadge', 'Strict proxy')}</span>
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <span
            className="grid size-6 shrink-0 place-items-center rounded-[6px]"
            data-network-proxy-icon=""
            data-network-proxy-app-name={proxyAppDisplayName || undefined}
            title={proxyIconTitle}
          >
            {hasRealProxyAppIcon ? (
              <img
                src={snapshot.proxyAppIconDataUrl}
                alt={proxyIconTitle}
                className="block size-5 shrink-0 rounded-[4px] object-contain"
                data-network-proxy-app-img=""
                draggable={false}
              />
            ) : (
              <ProxyClientGlyph
                clientName={snapshot.proxyAppName || snapshot.proxyClientName}
                status={egressStatus}
              />
            )}
          </span>
          <SignalBars status={egressStatus} />
          <button
            ref={settingsToggleRef}
            type="button"
            aria-expanded={settingsOpen}
            aria-label={t('components.rightSidebar.network.settings', 'Settings')}
            title={t('components.rightSidebar.network.settings', 'Settings')}
            data-network-settings-toggle=""
            onClick={() => setSettingsOpen((open) => !open)}
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              settingsOpen && 'bg-[var(--network-hover)] text-[var(--network-text-primary)]'
            )}
          >
            <Settings size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      </div>

      {alertBanner}

      <NetworkEgressSettingsDrawer
        open={settingsOpen}
        toggleRef={settingsToggleRef}
        onClose={handleCloseSettings}
        fallbackLabel={snapshot.proxyClientName}
        showFullIp={effectiveShowFullIp}
        onToggleShowFullIp={handleToggleShowFullIp}
        showLiveCurves={effectiveShowLiveCurves}
        onToggleShowLiveCurves={handleToggleShowLiveCurves}
        blockedHistoryCount={derived.hasBlockedHistory ? derived.blockedCount : 0}
        onOpenBlockedHistory={onOpenBlockedHistory}
        proxyNodePinBar={proxyNodePinBar}
        claudeGuardControl={
          onToggleClaudeGuard ? (
            <NetworkClaudeGuardControl
              enabled={claudeGuardEnabled}
              blockedCount={snapshot.totals.blocked}
              blockedTelemetryConnections={snapshot.recentConnections.filter(
                (item) => item.routeType === 'blocked' && isClaudeTelemetryDomain(item.domain)
              )}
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
        residueCleaner={residueCleaner}
      />

      <NetworkEgressSeenCard
        egress={effectiveEgress}
        freshness={egressFreshness}
        now={effectiveNow}
        ipMasked={ipMasked}
        onToggleMask={() => handleToggleShowFullIp(ipMasked)}
      />

      <NetworkMetricsStrip
        metricsValid={metricsValid}
        responseMs={responseMs}
        downloadBytesPerSec={snapshot.downloadBytesPerSec}
        ipStableSince={effectiveEgress?.ipStableSince}
        effectiveNow={effectiveNow}
      />
    </header>
  )
}

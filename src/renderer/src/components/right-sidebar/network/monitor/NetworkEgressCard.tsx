import { useEffect, useState, type ReactNode } from 'react'
import type {
  NetworkEgressStatus,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import type { ShieldVmMemoryReclaim } from '../../../../../../shared/security/shield-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { egressStatusOf, stableDuration, type StableDuration } from './network-monitor-presentation'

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
  if (!reclaim) {
    return false
  }
  return reclaim.state !== 'idle' || Boolean(reclaim.reason)
}

function SignalBars({ status }: { status: NetworkEgressStatus }): React.JSX.Element {
  const color = STATUS_BAR[status]
  return (
    <span className="flex h-4 w-4 shrink-0 items-end justify-between" aria-hidden>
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
  onRefresh,
  onToggleIsolation
}: {
  snapshot: NetworkMonitorSnapshot
  refreshing: boolean
  isolationEnabled: boolean
  isolationBusy?: boolean
  isolationError?: string | null
  isolationSetup?: ReactNode
  memoryReclaim?: ReactNode
  memoryReclaimState?: ShieldVmMemoryReclaim
  onRefresh: () => void
  onToggleIsolation: (enabled: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [settingsOpen, setSettingsOpen] = useState(false)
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
  const seen = egress
    ? t('components.rightSidebar.network.gradeLine', '{{country}}, grade {{grade}}', {
        country: egress.countryName,
        grade: egress.grade
      })
    : t('components.rightSidebar.network.pendingCheck', 'Waiting for a check')
  const showMemory = settingsOpen || memoryNeedsNotice(memoryReclaimState)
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
    <header className="flex shrink-0 flex-col gap-3 px-3 pt-3 pb-2" data-network-egress-card="">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          data-network-egress-status={status}
          title={t('components.rightSidebar.network.refreshEgress', 'Refresh exit check')}
          className="flex min-w-0 items-start gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
        >
          <SignalBars status={status} />
          <span className="min-w-0">
            <span className={cn('block text-sm font-semibold leading-5', STATUS_TITLE[status])}>
              {title}
            </span>
            <span
              className="block truncate font-mono text-[11px] leading-4 text-muted-foreground"
              data-network-egress-line=""
            >
              {egress?.ip ?? ''}
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-expanded={settingsOpen}
          data-network-settings-toggle=""
          onClick={() => setSettingsOpen((open) => !open)}
          className="shrink-0 rounded-md border border-border px-2 py-0.5 text-[11px] text-foreground/80 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('components.rightSidebar.network.settings', 'Settings')}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <div className="text-[11px] leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.seenBySites', 'Sites see')}
          </div>
          <div className="truncate text-xs font-semibold leading-5 text-foreground">{seen}</div>
        </div>
        <div className="min-w-0">
          <div className="text-[11px] leading-4 text-muted-foreground">
            {t('components.rightSidebar.network.ipUnchanged', 'IP unchanged')}
          </div>
          <div className="truncate text-xs font-semibold leading-5 text-foreground tabular-nums">
            <DurationText duration={stableDuration(egress?.ipStableSince, now)} t={t} />
          </div>
        </div>
      </div>
      {settingsOpen && (
        <div
          className="flex flex-col gap-2 border-t border-border pt-2"
          data-network-settings-panel=""
        >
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

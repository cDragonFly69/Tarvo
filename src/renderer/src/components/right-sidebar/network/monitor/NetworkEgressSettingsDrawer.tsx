import { History, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { NetworkStrictProxyControl } from './NetworkStrictProxyControl'

export function NetworkEgressSettingsDrawer({
  open,
  toggleRef,
  onClose,
  fallbackLabel,
  showFullIp,
  onToggleShowFullIp,
  showLiveCurves,
  onToggleShowLiveCurves,
  blockedHistoryCount = 0,
  onOpenBlockedHistory,
  claudeGuardControl,
  strictProxyEnabled,
  strictProxyUrl,
  strictProxyBusy,
  strictProxyError,
  onToggleStrictProxy,
  onSaveStrictProxyUrl,
  proxyNodePinBar,
  residueCleaner
}: {
  open: boolean
  toggleRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  fallbackLabel: string
  showFullIp: boolean
  onToggleShowFullIp: (show: boolean) => void
  showLiveCurves: boolean
  onToggleShowLiveCurves: (show: boolean) => void
  blockedHistoryCount?: number
  onOpenBlockedHistory?: () => void
  claudeGuardControl?: ReactNode
  strictProxyEnabled?: boolean
  strictProxyUrl?: string
  strictProxyBusy?: boolean
  strictProxyError?: string | null
  onToggleStrictProxy?: (enabled: boolean) => void
  onSaveStrictProxyUrl?: (url: string) => void
  proxyNodePinBar?: ReactNode
  residueCleaner?: ReactNode
}): React.JSX.Element | null {
  const t = useTranslate()
  const drawerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        onClose()
      }
    }
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node
      if (drawerRef.current?.contains(target) || toggleRef.current?.contains(target)) {
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [open, onClose, toggleRef])

  if (!open) {
    return null
  }

  return (
    <div
      ref={drawerRef}
      className="flex flex-col gap-3 border-t border-[var(--network-divider)] py-3"
      data-network-settings-panel=""
    >
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold text-[var(--network-text-secondary)]">
          {t('components.rightSidebar.network.settings', 'Settings')}
        </span>
        <button
          type="button"
          onClick={onClose}
          data-network-settings-close=""
          aria-label={t('components.rightSidebar.network.closeSettings', 'Close settings')}
          className="grid size-7 place-items-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X size={14} aria-hidden />
        </button>
      </div>

      {/* Display preferences required by spec: show full IP & show live curves */}
      <div className="flex flex-col gap-2.5 border-b border-[var(--network-divider)] pb-3">
        <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[var(--network-text-primary)]">
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">
              {t('components.rightSidebar.network.showFullIpTitle', 'Show full IP')}
            </span>
            <span className="text-[11px] text-[var(--network-text-secondary)]">
              {t(
                'components.rightSidebar.network.showFullIpHint',
                'Hide exit IP, address range, and exact globe pinpoint when off'
              )}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={t('components.rightSidebar.network.showFullIpTitle', 'Show full IP')}
            data-network-pref-show-full-ip=""
            className="size-4 shrink-0 accent-primary"
            checked={showFullIp}
            onChange={(event) => onToggleShowFullIp(event.currentTarget.checked)}
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[var(--network-text-primary)]">
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">
              {t('components.rightSidebar.network.showLiveCurvesTitle', 'Show live traffic curves')}
            </span>
            <span className="text-[11px] text-[var(--network-text-secondary)]">
              {t(
                'components.rightSidebar.network.showLiveCurvesHint',
                'Keep cumulative traffic, latency, and block notices when off'
              )}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={t(
              'components.rightSidebar.network.showLiveCurvesTitle',
              'Show live traffic curves'
            )}
            data-network-pref-show-live-curves=""
            className="size-4 shrink-0 accent-primary"
            checked={showLiveCurves}
            onChange={(event) => onToggleShowLiveCurves(event.currentTarget.checked)}
          />
        </label>
      </div>

      {proxyNodePinBar}
      {claudeGuardControl}
      {onToggleStrictProxy && (
        <NetworkStrictProxyControl
          enabled={Boolean(strictProxyEnabled)}
          proxyUrl={strictProxyUrl ?? ''}
          fallbackLabel={fallbackLabel}
          busy={strictProxyBusy}
          error={strictProxyError}
          onToggle={onToggleStrictProxy}
          onSaveUrl={onSaveStrictProxyUrl}
        />
      )}
      {blockedHistoryCount > 0 && onOpenBlockedHistory && (
        <button
          type="button"
          onClick={() => {
            onClose()
            onOpenBlockedHistory()
          }}
          data-network-view-blocked-history=""
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[7px] border border-[var(--network-divider)] bg-[var(--network-surface)] px-2.5 text-xs font-medium text-[var(--network-text-primary)] transition-colors hover:bg-[var(--network-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <History size={13} aria-hidden />
          <span>
            {t(
              'components.rightSidebar.network.viewBlockedHistory',
              'View blocked history ({{count}})',
              { count: blockedHistoryCount }
            )}
          </span>
        </button>
      )}
      {residueCleaner}
    </div>
  )
}

import { ArrowRightLeft, CheckCircle2, ChevronRight, RefreshCw, ShieldAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ClaudeProxyGuardState } from '../../../../../../shared/network/managed-network'
import type { ClaudeGuardAlert } from '../../../../../../shared/security/claude-guard-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { ClaudeProxyBlockedDetailsDialog } from '../../../notifications/ClaudeProxyBlockedDetailsDialog'
import { ClaudeStrictProxyEnableButton } from '../../../notifications/ClaudeStrictProxyEnableButton'
import {
  canTrustEgressState,
  getPlainBlockBannerText,
  getPlainBlockReasonLabel,
  resolveBlockedDisplayCount
} from '../../../notifications/claude-proxy-guard-copy'

export function NetworkClaudeGuardBanner({
  alerts,
  proxyGuard = null,
  recheckingProxyGuard = false,
  clearingBlockedLog = false,
  trustingEgress = false,
  switchingSystemProxy = false,
  externalDetailsOpen = false,
  onExternalDetailsOpenChange,
  onRetryStatus,
  onRecheckProxyGuard,
  onClearBlockedLog,
  onTrustEgress,
  onSwitchToSystemProxy,
  onDismiss
}: {
  alerts: readonly ClaudeGuardAlert[]
  proxyGuard?: ClaudeProxyGuardState | null
  recheckingProxyGuard?: boolean
  clearingBlockedLog?: boolean
  trustingEgress?: boolean
  switchingSystemProxy?: boolean
  externalDetailsOpen?: boolean
  onExternalDetailsOpenChange?: (open: boolean) => void
  onRetryStatus?: () => void
  onRecheckProxyGuard?: () => void
  onClearBlockedLog?: () => void
  onTrustEgress?: () => void
  onSwitchToSystemProxy?: () => void
  onDismiss: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [internalDetailsOpen, setInternalDetailsOpen] = useState(false)
  const [guidanceExpanded, setGuidanceExpanded] = useState(false)

  const detailsOpen = internalDetailsOpen || externalDetailsOpen
  const setDetailsOpen = (open: boolean): void => {
    setInternalDetailsOpen(open)
    onExternalDetailsOpenChange?.(open)
  }

  useEffect(() => {
    if (alerts.length === 0 || detailsOpen) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onDismiss()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [alerts.length, detailsOpen, onDismiss])

  if (alerts.length === 0 && !detailsOpen && !onRetryStatus) {
    return null
  }

  const hasProxyStalledAlert = alerts.some((alert) => alert.kind === 'proxy-stalled')
  const showTrustEgress = Boolean(onTrustEgress && canTrustEgressState(proxyGuard))
  const showSwitchSystemProxy = Boolean(
    proxyGuard?.blocked && onSwitchToSystemProxy && proxyGuard?.suggestedSystemProxyUrl
  )
  const showStrictEnable = proxyGuard?.reason === 'strict-proxy-off'
  const hasInlineRecoveryActions =
    hasProxyStalledAlert && (showTrustEgress || showSwitchSystemProxy || showStrictEnable)
  const blockedCount = resolveBlockedDisplayCount(proxyGuard)

  const blockReason = proxyGuard?.blocked ? getPlainBlockReasonLabel(t, proxyGuard.reason) : null
  const primaryCompactLabel = hasProxyStalledAlert
    ? (blockReason ??
      (blockedCount > 0
        ? t(
            'components.rightSidebar.network.blockedCompactCount',
            'Blocked {{count}} Claude requests',
            { count: blockedCount }
          )
        : t('components.rightSidebar.network.blockedCompactGeneric', 'Claude requests blocked')))
    : alerts[0]?.kind === 'direct-bypass'
      ? t(
          'components.rightSidebar.network.claudeGuardDirectBypass',
          'A Claude process is connecting directly without the proxy. Check your proxy switch.'
        )
      : alerts[0]?.kind === 'same-ip-multi-account'
        ? t(
            'components.rightSidebar.network.claudeGuardSameIpMultiAccount',
            '{{count}} Claude accounts are online on the same exit IP. Stagger usage or bind separate proxies.',
            { count: alerts[0].count }
          )
        : ''

  return (
    <>
      {onRetryStatus && (
        <button
          type="button"
          onClick={onRetryStatus}
          className="py-2 text-left text-xs text-status-warning-text hover:underline"
        >
          {t(
            'components.rightSidebar.network.guardUnavailable',
            'Could not update Claude protection status. Retry the check.'
          )}
        </button>
      )}
      {alerts.length > 0 && (
        <div
          role="status"
          data-claude-guard-banner=""
          className="flex shrink-0 flex-col gap-1.5 pt-1 pb-2 transition-[opacity,transform] duration-200 motion-reduce:transition-none"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (hasProxyStalledAlert) {
                  setDetailsOpen(true)
                } else {
                  setGuidanceExpanded((prev) => !prev)
                }
              }}
              data-claude-guard-view-details=""
              className="flex min-h-[34px] min-w-0 flex-1 items-center gap-1.5 rounded-[8px] bg-[var(--network-warn-bg)] px-2.5 py-1.5 text-left text-[12px] font-medium leading-4 text-[var(--network-warn-text)] transition-opacity duration-120 hover:opacity-90 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ShieldAlert size={14} className="shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 break-words tabular-nums">
                {primaryCompactLabel}
                {blockReason && blockedCount > 0 && (
                  <span className="block text-2xs font-normal">
                    {t('components.rightSidebar.network.blockedTimes', 'Blocked: {{count}}', {
                      count: blockedCount,
                      defaultValue_one: 'Blocked: {{count}}'
                    })}
                  </span>
                )}
              </span>
              <ChevronRight size={13} className="shrink-0 opacity-75" aria-hidden />
            </button>

            {hasProxyStalledAlert && onRecheckProxyGuard && (
              <button
                type="button"
                disabled={recheckingProxyGuard}
                onClick={onRecheckProxyGuard}
                data-claude-guard-recheck=""
                className="inline-flex h-[34px] shrink-0 items-center gap-1 rounded-[8px] border border-[var(--network-divider)] bg-[var(--network-surface)] px-2.5 text-[12px] font-medium text-[var(--network-text-primary)] transition-colors duration-120 hover:bg-[var(--network-hover)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                {recheckingProxyGuard && (
                  <RefreshCw size={12} aria-hidden className="shrink-0 motion-safe:animate-spin" />
                )}
                <span>
                  {recheckingProxyGuard
                    ? t('components.rightSidebar.network.rechecking', 'Checking…')
                    : t('components.rightSidebar.network.claudeBlockRecheck', 'Recheck')}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onDismiss}
              data-claude-guard-banner-close=""
              aria-label={t(
                'components.rightSidebar.network.claudeGuardDismiss',
                'Dismiss reminder'
              )}
              title={t('components.rightSidebar.network.claudeGuardDismiss', 'Dismiss reminder')}
              className="grid size-7 shrink-0 place-items-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X size={13} aria-hidden />
            </button>
          </div>

          {/* Keep alert semantics accessible and show recovery controls when applicable. */}
          <div
            className={cn(
              'space-y-1.5 text-[11.5px] leading-4 text-[var(--network-text-secondary)]',
              !hasInlineRecoveryActions &&
                !guidanceExpanded &&
                alerts.length === 1 &&
                hasProxyStalledAlert
                ? 'sr-only'
                : 'px-0.5'
            )}
          >
            {alerts.map((alert) => {
              const text =
                alert.kind === 'proxy-stalled'
                  ? getPlainBlockBannerText(t, proxyGuard?.reason, proxyGuard)
                  : alert.kind === 'direct-bypass'
                    ? t(
                        'components.rightSidebar.network.claudeGuardDirectBypass',
                        'A Claude process is connecting directly without the proxy. Check your proxy switch.'
                      )
                    : t(
                        'components.rightSidebar.network.claudeGuardSameIpMultiAccount',
                        '{{count}} Claude accounts are online on the same exit IP. Stagger usage or bind separate proxies.',
                        { count: alert.count }
                      )
              return (
                <p key={alert.kind} data-claude-guard-alert={alert.kind} className="break-words">
                  {text}
                </p>
              )
            })}
            {hasInlineRecoveryActions && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {showStrictEnable && <ClaudeStrictProxyEnableButton />}
                {showSwitchSystemProxy && (
                  <button
                    type="button"
                    disabled={switchingSystemProxy}
                    onClick={onSwitchToSystemProxy}
                    data-claude-guard-switch-system-proxy=""
                    className="inline-flex h-7 items-center gap-1 rounded-[7px] border border-emerald-600/35 bg-emerald-500/12 px-2 text-[11.5px] font-medium text-[var(--network-status-ok-text)] transition-colors hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <ArrowRightLeft size={12} aria-hidden className="shrink-0" />
                    <span>
                      {t(
                        'components.rightSidebar.network.claudeBlockSwitchSystemProxy',
                        'Switch to system proxy'
                      )}
                    </span>
                  </button>
                )}
                {showTrustEgress && (
                  <button
                    type="button"
                    disabled={trustingEgress}
                    onClick={onTrustEgress}
                    data-claude-guard-trust-egress=""
                    className="inline-flex h-7 items-center gap-1 rounded-[7px] bg-[var(--network-warn-bg)] px-2 text-[11.5px] font-medium text-[var(--network-warn-text)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <CheckCircle2 size={12} aria-hidden className="shrink-0" />
                    <span>
                      {t(
                        'components.rightSidebar.network.claudeBlockTrustNewEgress',
                        'Node pinned · Reset and resume'
                      )}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      <ClaudeProxyBlockedDetailsDialog
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        guardState={proxyGuard}
        rechecking={recheckingProxyGuard}
        clearing={clearingBlockedLog}
        trustingEgress={trustingEgress}
        switchingSystemProxy={switchingSystemProxy}
        onRecheck={onRecheckProxyGuard}
        onClear={onClearBlockedLog}
        onTrustEgress={onTrustEgress}
        onSwitchToSystemProxy={onSwitchToSystemProxy}
      />
    </>
  )
}

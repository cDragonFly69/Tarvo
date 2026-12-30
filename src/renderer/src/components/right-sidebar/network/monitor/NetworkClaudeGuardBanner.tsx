import { AlertTriangle, ArrowRightLeft, CheckCircle2, ListFilter, RefreshCw, X } from 'lucide-react'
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
  resolveBlockedDisplayCount
} from '../../../notifications/claude-proxy-guard-copy'

export function NetworkClaudeGuardBanner({
  alerts,
  proxyGuard = null,
  recheckingProxyGuard = false,
  clearingBlockedLog = false,
  trustingEgress = false,
  switchingSystemProxy = false,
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
  onRecheckProxyGuard?: () => void
  onClearBlockedLog?: () => void
  onTrustEgress?: () => void
  onSwitchToSystemProxy?: () => void
  onDismiss: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [detailsOpen, setDetailsOpen] = useState(false)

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

  if (alerts.length === 0 && !detailsOpen) {
    return null
  }

  const hasProxyStalledAlert = alerts.some((alert) => alert.kind === 'proxy-stalled')
  const showTrustEgress = Boolean(onTrustEgress && canTrustEgressState(proxyGuard))
  const showSwitchSystemProxy = Boolean(
    proxyGuard?.blocked && onSwitchToSystemProxy && proxyGuard?.suggestedSystemProxyUrl
  )
  const blockedCount = resolveBlockedDisplayCount(proxyGuard)
  const detailsButtonLabel =
    blockedCount > 0
      ? t(
          'components.rightSidebar.network.claudeBlockViewDetailsCount',
          'View blocked details ({{count}})',
          {
            count: blockedCount
          }
        )
      : t('components.rightSidebar.network.claudeBlockViewDetails', 'View blocked details')

  return (
    <>
      {alerts.length > 0 && (
        <div
          role="status"
          data-claude-guard-banner=""
          className="mx-3 mt-2.5 flex shrink-0 items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-4 text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200"
        >
          <AlertTriangle
            size={14}
            className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="space-y-1">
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
            </div>
            {hasProxyStalledAlert && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {proxyGuard?.reason === 'strict-proxy-off' && <ClaudeStrictProxyEnableButton />}
                {showSwitchSystemProxy && (
                  <button
                    type="button"
                    disabled={switchingSystemProxy}
                    onClick={onSwitchToSystemProxy}
                    data-claude-guard-switch-system-proxy=""
                    className="inline-flex h-6 items-center gap-1 rounded-md border border-emerald-600/40 bg-emerald-500/20 px-2 text-[11px] font-medium text-emerald-950 transition-colors hover:bg-emerald-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:border-emerald-300/35 dark:bg-emerald-400/20 dark:text-emerald-100 dark:hover:bg-emerald-400/30"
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
                    className="inline-flex h-6 items-center gap-1 rounded-md border border-amber-700/45 bg-amber-500/25 px-2 text-[11px] font-medium text-amber-950 transition-colors hover:bg-amber-500/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:border-amber-300/45 dark:bg-amber-400/25 dark:text-amber-50 dark:hover:bg-amber-400/35"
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
                <button
                  type="button"
                  onClick={() => setDetailsOpen(true)}
                  data-claude-guard-view-details=""
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-amber-600/35 bg-amber-500/15 px-2 text-[11px] font-medium text-amber-950 transition-colors hover:bg-amber-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-amber-300/35 dark:bg-amber-400/15 dark:text-amber-100 dark:hover:bg-amber-400/25"
                >
                  <ListFilter size={12} aria-hidden className="shrink-0" />
                  <span>{detailsButtonLabel}</span>
                </button>
                {onRecheckProxyGuard && (
                  <button
                    type="button"
                    disabled={recheckingProxyGuard}
                    onClick={onRecheckProxyGuard}
                    data-claude-guard-recheck=""
                    className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-amber-800/90 transition-colors hover:bg-amber-500/20 hover:text-amber-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:text-amber-200/90 dark:hover:bg-amber-400/20 dark:hover:text-amber-50"
                  >
                    <RefreshCw
                      size={11}
                      aria-hidden
                      className={cn('shrink-0', recheckingProxyGuard && 'animate-spin')}
                    />
                    <span>
                      {t('components.rightSidebar.network.claudeBlockRecheck', 'Recheck')}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onDismiss}
            data-claude-guard-banner-close=""
            aria-label={t('components.rightSidebar.network.claudeGuardDismiss', 'Dismiss reminder')}
            title={t('components.rightSidebar.network.claudeGuardDismiss', 'Dismiss reminder')}
            className="shrink-0 rounded p-0.5 text-amber-700/80 transition-colors hover:bg-amber-500/20 hover:text-amber-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-300/80 dark:hover:text-amber-100"
          >
            <X size={13} aria-hidden />
          </button>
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

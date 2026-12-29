import { ArrowRightLeft, CheckCircle2, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-react'
import type { ClaudeProxyGuardState } from '../../../../shared/network/managed-network'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  canTrustEgressState,
  EMPTY_BLOCKED_REQUESTS,
  formatBlockedTarget,
  formatBlockedTimestamp,
  getPlainActionBadgeLabel,
  getPlainBlockBannerText,
  getPlainBlockReasonLabel,
  getPlainRequestKindLabel,
  getSuggestedSystemProxyNotice,
  resolveBlockedDisplayCount
} from './claude-proxy-guard-copy'

export type ClaudeProxyBlockedDetailsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  guardState: ClaudeProxyGuardState | null
  rechecking?: boolean
  clearing?: boolean
  trustingEgress?: boolean
  switchingSystemProxy?: boolean
  onRecheck?: () => void
  onClear?: () => void
  onTrustEgress?: () => void
  onSwitchToSystemProxy?: () => void
}

/**
 * Plain-language detail dialog listing Claude requests intercepted or active connections cut
 * while the upstream proxy is unavailable. Supports top-right close button, outside click, and Esc.
 */
export function ClaudeProxyBlockedDetailsDialog({
  open,
  onOpenChange,
  guardState,
  rechecking = false,
  clearing = false,
  trustingEgress = false,
  switchingSystemProxy = false,
  onRecheck,
  onClear,
  onTrustEgress,
  onSwitchToSystemProxy
}: ClaudeProxyBlockedDetailsDialogProps): React.JSX.Element {
  const t = useTranslate()
  const items = guardState?.recentBlockedRequests ?? EMPTY_BLOCKED_REQUESTS
  const totalCount = resolveBlockedDisplayCount(guardState)
  const isBlocked = Boolean(guardState?.blocked)
  const showTrustEgress = Boolean(onTrustEgress && canTrustEgressState(guardState))
  const suggestedSystemNotice = isBlocked ? getSuggestedSystemProxyNotice(t, guardState) : null
  const showSwitchSystemProxy = Boolean(
    isBlocked && onSwitchToSystemProxy && guardState?.suggestedSystemProxyUrl
  )
  const reasonLabel = isBlocked
    ? getPlainBlockReasonLabel(t, guardState?.reason)
    : t('components.rightSidebar.network.claudeBlockStatusRecovered', 'Proxy recovered')
  const proxyLabel =
    guardState?.proxyEndpoint ||
    t('components.rightSidebar.network.claudeBlockProxyNone', 'No proxy detected')
  const canClear = Boolean(onClear) && (items.length > 0 || totalCount > 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        surface="opaque-panel"
        data-claude-blocked-details-dialog=""
        onEscapeKeyDown={(event) => {
          event.stopPropagation()
        }}
        className="w-[min(520px,calc(100vw-2rem))] max-w-[520px] overflow-hidden border border-border bg-popover text-popover-foreground shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/80 px-4 py-3.5">
          <DialogHeader className="min-w-0 flex-1 space-y-1 text-left">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-600 dark:bg-amber-400/15 dark:text-amber-400">
                <ShieldAlert className="size-3.5" aria-hidden />
              </span>
              <DialogTitle className="text-sm font-semibold text-foreground">
                {t(
                  'components.rightSidebar.network.claudeBlockDetailsTitle',
                  'Blocked Claude requests'
                )}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs leading-5 text-muted-foreground">
              {isBlocked
                ? getPlainBlockBannerText(t, guardState?.reason, guardState)
                : t(
                    'components.rightSidebar.network.claudeBlockDetailsSubtitleRecovered',
                    'The proxy is back online. Below are the recent requests caught during the pause.'
                  )}
            </DialogDescription>
          </DialogHeader>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            data-claude-blocked-details-close=""
            aria-label={t('components.rightSidebar.network.claudeBlockDetailsClose', 'Close')}
            title={t('components.rightSidebar.network.claudeBlockDetailsClose', 'Close')}
            className="size-7 shrink-0 rounded-md border border-border/70 bg-background/60 text-foreground/80 hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </Button>
        </div>

        <div className="space-y-3 p-4">
          <div
            data-claude-blocked-details-summary=""
            className="rounded-lg border border-border/70 bg-muted/40 p-3 text-xs"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground">
                  {t('components.rightSidebar.network.claudeBlockSummaryReason', 'Reason')}
                </div>
                <div
                  className={cn(
                    'mt-0.5 truncate font-medium',
                    isBlocked
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                  )}
                  title={reasonLabel}
                >
                  {reasonLabel}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground">
                  {t('components.rightSidebar.network.claudeBlockSummaryProxy', 'Detected proxy')}
                </div>
                <div
                  className="mt-0.5 truncate font-mono text-[11px] text-foreground"
                  title={proxyLabel}
                >
                  {proxyLabel}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground">
                  {t('components.rightSidebar.network.claudeBlockSummaryCount', 'Total blocked')}
                </div>
                <div
                  className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground"
                  data-claude-blocked-total-count=""
                >
                  {totalCount}
                </div>
              </div>
            </div>

            {suggestedSystemNotice && (
              <div
                data-claude-blocked-details-suggested-proxy=""
                className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200"
              >
                <span className="min-w-0 flex-1 break-words">{suggestedSystemNotice}</span>
                {showSwitchSystemProxy && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={switchingSystemProxy}
                    onClick={onSwitchToSystemProxy}
                    data-claude-blocked-details-switch-system-proxy=""
                  >
                    <ArrowRightLeft className="size-3" aria-hidden />
                    {t(
                      'components.rightSidebar.network.claudeBlockSwitchSystemProxy',
                      'Switch to system proxy'
                    )}
                  </Button>
                )}
              </div>
            )}

            {(onRecheck || onClear || showTrustEgress) && (
              <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-2.5">
                {showTrustEgress && (
                  <Button
                    type="button"
                    variant="default"
                    size="xs"
                    disabled={trustingEgress}
                    onClick={onTrustEgress}
                    data-claude-blocked-details-trust-egress=""
                  >
                    <CheckCircle2 className="size-3" aria-hidden />
                    {t(
                      'components.rightSidebar.network.claudeBlockTrustNewEgress',
                      'Node pinned · Reset and resume'
                    )}
                  </Button>
                )}
                {onRecheck && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={rechecking}
                    onClick={onRecheck}
                    data-claude-blocked-details-recheck=""
                  >
                    <RefreshCw className={cn('size-3', rechecking && 'animate-spin')} aria-hidden />
                    {t('components.rightSidebar.network.claudeBlockRecheck', 'Recheck')}
                  </Button>
                )}
                {onClear && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={!canClear || clearing}
                    onClick={onClear}
                    data-claude-blocked-details-clear=""
                  >
                    <Trash2 className="size-3" aria-hidden />
                    {t('components.rightSidebar.network.claudeBlockClearLog', 'Clear log')}
                  </Button>
                )}
              </div>
            )}
          </div>

          <div
            data-claude-blocked-details-list=""
            className="max-h-[300px] overflow-y-auto rounded-lg border border-border/70 bg-background/70 scrollbar-sleek"
          >
            {items.length === 0 ? (
              <div
                data-claude-blocked-empty=""
                className="flex flex-col items-center justify-center gap-2 px-5 py-8 text-center"
              >
                <span className="inline-flex size-9 items-center justify-center rounded-full bg-amber-500/12 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300">
                  <ShieldAlert className="size-4" aria-hidden />
                </span>
                <p className="max-w-[360px] text-xs leading-5 text-muted-foreground">
                  {t(
                    'components.rightSidebar.network.claudeBlockEmptyHint',
                    'Disconnect protection is active, and no specific Claude requests have been blocked yet. Any new Claude requests will be caught here until the proxy recovers.'
                  )}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {items.map((item) => {
                  const target = formatBlockedTarget(item.host, item.port)
                  const isCut = item.kind === 'tunnel_cut'
                  const actionLabel = getPlainActionBadgeLabel(t, item.kind)
                  const kindLabel = getPlainRequestKindLabel(t, item.kind)
                  const itemReason = getPlainBlockReasonLabel(t, item.reasonCode)
                  return (
                    <li
                      key={item.id}
                      data-claude-blocked-item={item.kind}
                      className="flex flex-col gap-1 px-3 py-2.5 text-xs transition-colors hover:bg-muted/35"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-foreground"
                          title={target}
                        >
                          {target}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={cn(
                              'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium',
                              isCut
                                ? 'bg-rose-500/15 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300'
                                : 'bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300'
                            )}
                          >
                            {actionLabel}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {formatBlockedTimestamp(item.timestamp)}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span>{kindLabel}</span>
                        <span aria-hidden className="text-border">
                          ·
                        </span>
                        <span className="min-w-0 break-words">{itemReason}</span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

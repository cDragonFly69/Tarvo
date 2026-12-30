import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  CheckCircle2,
  ListFilter,
  RefreshCw,
  Settings2,
  ShieldAlert,
  X
} from 'lucide-react'
import type { ClaudeProxyGuardState } from '../../../../shared/network/managed-network'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { ClaudeProxyBlockedDetailsDialog } from './ClaudeProxyBlockedDetailsDialog'
import { ClaudeStrictProxyEnableButton } from './ClaudeStrictProxyEnableButton'
import {
  canTrustEgressState,
  getPlainBlockBannerText,
  resolveBlockedDisplayCount
} from './claude-proxy-guard-copy'

export type ClaudeProxyBlockNoticeApi = {
  getClaudeProxyGuardState?: () => Promise<ClaudeProxyGuardState>
  recheckClaudeProxyGuard?: () => Promise<ClaudeProxyGuardState>
  trustClaudeProxyEgress?: () => Promise<ClaudeProxyGuardState>
  switchClaudeProxyToSystem?: (suggestedUrl?: string) => Promise<ClaudeProxyGuardState>
  clearClaudeProxyBlockedLog?: () => Promise<ClaudeProxyGuardState>
  onClaudeProxyGuardChange?: (callback: (state: ClaudeProxyGuardState) => void) => () => void
}

function resolveBridge(
  explicitApi?: ClaudeProxyBlockNoticeApi
): ClaudeProxyBlockNoticeApi | undefined {
  return explicitApi ?? window.api?.settings?.managedNetwork
}

/**
 * Floating notice shown when Claude requests are locally blocked because the upstream proxy
 * stopped or stalled without traffic. Supports top-right close button, clicking outside, and Esc.
 */
export function ClaudeProxyBlockNoticeCard({
  api: explicitApi
}: {
  api?: ClaudeProxyBlockNoticeApi
} = {}): React.JSX.Element | null {
  const t = useTranslate()
  const api = resolveBridge(explicitApi)
  const cardRef = useRef<HTMLDivElement>(null)
  const [guardState, setGuardState] = useState<ClaudeProxyGuardState | null>(null)
  const [dismissedBlockedAt, setDismissedBlockedAt] = useState<number | null>(null)
  const [rechecking, setRechecking] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [trustingEgress, setTrustingEgress] = useState(false)
  const [switchingSystemProxy, setSwitchingSystemProxy] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)

  useEffect(() => {
    if (!api?.getClaudeProxyGuardState && !api?.onClaudeProxyGuardChange) {
      return
    }
    let disposed = false
    const apply = (next: ClaudeProxyGuardState | undefined): void => {
      if (disposed || !next) {
        return
      }
      setGuardState(next)
      if (!next.blocked) {
        setDismissedBlockedAt(null)
      }
    }
    const unsubscribe = api.onClaudeProxyGuardChange?.(apply)
    void api
      .getClaudeProxyGuardState?.()
      .then(apply)
      .catch(() => {})
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [api])

  const blockedAt = guardState?.blocked ? (guardState.blockedAt ?? 1) : null
  const visible = Boolean(guardState?.blocked && blockedAt !== dismissedBlockedAt)

  const dismiss = useCallback(() => {
    if (blockedAt !== null) {
      setDismissedBlockedAt(blockedAt)
    }
  }, [blockedAt])

  useEffect(() => {
    if (!visible || detailsOpen) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        dismiss()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Node && cardRef.current && !cardRef.current.contains(target)) {
        dismiss()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [visible, detailsOpen, dismiss])

  if (!visible && !detailsOpen) {
    return null
  }

  const handleRecheck = (): void => {
    if (!api?.recheckClaudeProxyGuard || rechecking) {
      return
    }
    setRechecking(true)
    void api
      .recheckClaudeProxyGuard()
      .then((next) => {
        if (next) {
          setGuardState(next)
          if (!next.blocked) {
            setDismissedBlockedAt(null)
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setRechecking(false)
      })
  }

  const handleClear = (): void => {
    if (!api?.clearClaudeProxyBlockedLog || clearing) {
      return
    }
    setClearing(true)
    void api
      .clearClaudeProxyBlockedLog()
      .then((next) => {
        if (next) {
          setGuardState(next)
        }
      })
      .catch(() => {})
      .finally(() => {
        setClearing(false)
      })
  }

  const handleTrustEgress = (): void => {
    if (!api?.trustClaudeProxyEgress || trustingEgress) {
      return
    }
    setTrustingEgress(true)
    void api
      .trustClaudeProxyEgress()
      .then((next) => {
        if (next) {
          setGuardState(next)
          if (!next.blocked) {
            setDismissedBlockedAt(null)
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setTrustingEgress(false)
      })
  }

  const handleSwitchSystemProxy = (): void => {
    if (!api?.switchClaudeProxyToSystem || switchingSystemProxy) {
      return
    }
    setSwitchingSystemProxy(true)
    void api
      .switchClaudeProxyToSystem(guardState?.suggestedSystemProxyUrl ?? undefined)
      .then((next) => {
        if (next) {
          setGuardState(next)
          if (!next.blocked) {
            setDismissedBlockedAt(null)
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setSwitchingSystemProxy(false)
      })
  }

  const showTrustEgress = Boolean(api?.trustClaudeProxyEgress && canTrustEgressState(guardState))
  const showSwitchSystemProxy = Boolean(
    guardState?.blocked && api?.switchClaudeProxyToSystem && guardState?.suggestedSystemProxyUrl
  )

  const handleOpenSettings = (): void => {
    dismiss()
    const { openSettingsPage, openSettingsTarget } = useAppStore.getState()
    openSettingsPage()
    openSettingsTarget({ pane: 'advanced', repoId: null, sectionId: 'managed-network' })
  }

  const blockedCount = resolveBlockedDisplayCount(guardState)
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
      {visible && guardState && (
        <Card
          ref={cardRef}
          role="alert"
          data-claude-proxy-block-card=""
          aria-labelledby="claude-proxy-block-notice-heading"
          className="border-amber-500/40 bg-background/95 backdrop-blur-sm dark:border-amber-400/35"
        >
          <CardHeader className="pb-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert
                  className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden
                />
                <CardTitle id="claude-proxy-block-notice-heading" className="text-sm">
                  {t(
                    'components.rightSidebar.network.claudeBlockCardTitle',
                    'Claude requests paused'
                  )}
                </CardTitle>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={dismiss}
                data-claude-proxy-block-close=""
                aria-label={t('components.rightSidebar.network.claudeBlockDetailsClose', 'Close')}
                title={t('components.rightSidebar.network.claudeBlockDetailsClose', 'Close')}
                className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-0">
            <CardDescription className="text-xs leading-5 text-foreground/85">
              {getPlainBlockBannerText(t, guardState.reason, guardState)}
            </CardDescription>
            {guardState.proxyEndpoint && (
              <p className="truncate font-mono text-[11px] text-muted-foreground">
                {t(
                  'components.rightSidebar.network.claudeBlockCurrentProxyPrefix',
                  'Current proxy: '
                )}
                {guardState.proxyEndpoint}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {guardState.reason === 'strict-proxy-off' && <ClaudeStrictProxyEnableButton />}
              {showSwitchSystemProxy && (
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  disabled={switchingSystemProxy}
                  onClick={handleSwitchSystemProxy}
                  data-claude-proxy-block-switch-system-proxy=""
                >
                  <ArrowRightLeft className="size-3" aria-hidden />
                  {t(
                    'components.rightSidebar.network.claudeBlockSwitchSystemProxy',
                    'Switch to system proxy'
                  )}
                </Button>
              )}
              {showTrustEgress && (
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  disabled={trustingEgress}
                  onClick={handleTrustEgress}
                  data-claude-proxy-block-trust-egress=""
                >
                  <CheckCircle2 className="size-3" aria-hidden />
                  {t(
                    'components.rightSidebar.network.claudeBlockTrustNewEgress',
                    'Node pinned · Reset and resume'
                  )}
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => setDetailsOpen(true)}
                data-claude-proxy-block-details=""
              >
                <ListFilter className="size-3" aria-hidden />
                {detailsButtonLabel}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={rechecking}
                onClick={handleRecheck}
                data-claude-proxy-block-recheck=""
              >
                <RefreshCw className={cn('size-3', rechecking && 'animate-spin')} aria-hidden />
                {t('components.rightSidebar.network.claudeBlockRecheck', 'Recheck')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={handleOpenSettings}
                data-claude-proxy-block-settings=""
              >
                <Settings2 className="size-3" aria-hidden />
                {t(
                  'components.rightSidebar.network.claudeBlockNetworkSettings',
                  'Network settings'
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <ClaudeProxyBlockedDetailsDialog
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        guardState={guardState}
        rechecking={rechecking}
        clearing={clearing}
        trustingEgress={trustingEgress}
        switchingSystemProxy={switchingSystemProxy}
        onRecheck={api?.recheckClaudeProxyGuard ? handleRecheck : undefined}
        onClear={api?.clearClaudeProxyBlockedLog ? handleClear : undefined}
        onTrustEgress={api?.trustClaudeProxyEgress ? handleTrustEgress : undefined}
        onSwitchToSystemProxy={api?.switchClaudeProxyToSystem ? handleSwitchSystemProxy : undefined}
      />
    </>
  )
}

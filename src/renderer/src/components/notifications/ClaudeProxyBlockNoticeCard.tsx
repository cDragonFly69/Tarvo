import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, Settings2, ShieldAlert, X } from 'lucide-react'
import type { ClaudeProxyGuardState } from '../../../../shared/network/managed-network'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'

export type ClaudeProxyBlockNoticeApi = {
  getClaudeProxyGuardState?: () => Promise<ClaudeProxyGuardState>
  recheckClaudeProxyGuard?: () => Promise<ClaudeProxyGuardState>
  onClaudeProxyGuardChange?: (callback: (state: ClaudeProxyGuardState) => void) => () => void
}

function resolveBridge(
  explicitApi?: ClaudeProxyBlockNoticeApi
): ClaudeProxyBlockNoticeApi | undefined {
  return explicitApi ?? window.api?.settings?.managedNetwork
}

function buildPlainDescription(state: ClaudeProxyGuardState): string {
  if (state.reason === 'proxy-missing') {
    return '当前未检测到可用代理，已自动拦住 Claude 请求以保护您的网络与隐私；开启代理后即可继续。'
  }
  return '代理已断开或无流量，已自动拦住 Claude 请求以保护您的网络与隐私；恢复代理后即可继续。'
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
  const api = resolveBridge(explicitApi)
  const cardRef = useRef<HTMLDivElement>(null)
  const [guardState, setGuardState] = useState<ClaudeProxyGuardState | null>(null)
  const [dismissedBlockedAt, setDismissedBlockedAt] = useState<number | null>(null)
  const [rechecking, setRechecking] = useState(false)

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
    if (!visible) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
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
  }, [visible, dismiss])

  if (!visible || !guardState) {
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

  const handleOpenSettings = (): void => {
    dismiss()
    const { openSettingsPage, openSettingsTarget } = useAppStore.getState()
    openSettingsPage()
    openSettingsTarget({ pane: 'advanced', repoId: null, sectionId: 'managed-network' })
  }

  return (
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
              已自动拦住 Claude 请求
            </CardTitle>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={dismiss}
            data-claude-proxy-block-close=""
            aria-label="关闭"
            title="关闭"
            className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2.5 pt-0">
        <CardDescription className="text-xs leading-5 text-foreground/85">
          {buildPlainDescription(guardState)}
        </CardDescription>
        {guardState.proxyEndpoint && (
          <p className="truncate font-mono text-[11px] text-muted-foreground">
            当前代理：{guardState.proxyEndpoint}
          </p>
        )}
        <div className="flex items-center gap-2 pt-0.5">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={rechecking}
            onClick={handleRecheck}
            data-claude-proxy-block-recheck=""
          >
            <RefreshCw className={cn('size-3', rechecking && 'animate-spin')} aria-hidden />
            重新检测
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleOpenSettings}
            data-claude-proxy-block-settings=""
          >
            <Settings2 className="size-3" aria-hidden />
            网络设置
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

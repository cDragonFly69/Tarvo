import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Settings2, X } from 'lucide-react'
import type { ClaudeSameIpSwitchAlert } from '../../../../shared/network/managed-network'
import { Card } from '../ui/card'
import { Button } from '../ui/button'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'

export type ClaudeSameIpSwitchNoticeApi = {
  getClaudeSameIpSwitchAlert?: () => Promise<ClaudeSameIpSwitchAlert | null>
  dismissClaudeSameIpSwitchAlert?: () => Promise<ClaudeSameIpSwitchAlert | null>
  onClaudeSameIpSwitch?: (callback: (alert: ClaudeSameIpSwitchAlert | null) => void) => () => void
}

function resolveBridge(
  explicitApi?: ClaudeSameIpSwitchNoticeApi
): ClaudeSameIpSwitchNoticeApi | undefined {
  return explicitApi ?? window.api?.settings?.managedNetwork
}

/**
 * Floating notice shown when switching to a different Claude account shares the exact same exit IP.
 * Supports top-right close button, clicking outside, and Esc.
 */
export function ClaudeSameIpSwitchNoticeCard({
  api: explicitApi
}: {
  api?: ClaudeSameIpSwitchNoticeApi
} = {}): React.JSX.Element | null {
  const t = useTranslate()
  const api = resolveBridge(explicitApi)
  const cardRef = useRef<HTMLDivElement>(null)
  const [alert, setAlert] = useState<ClaudeSameIpSwitchAlert | null>(null)
  const [dismissedId, setDismissedId] = useState<string | null>(null)

  useEffect(() => {
    if (!api?.getClaudeSameIpSwitchAlert && !api?.onClaudeSameIpSwitch) {
      return
    }
    let disposed = false
    const apply = (next: ClaudeSameIpSwitchAlert | null | undefined): void => {
      if (disposed) {
        return
      }
      setAlert(next ?? null)
      if (!next) {
        setDismissedId(null)
      }
    }
    const unsubscribe = api.onClaudeSameIpSwitch?.(apply)
    void api
      .getClaudeSameIpSwitchAlert?.()
      .then(apply)
      .catch(() => console.warn('无法同步 Claude 账号切换提醒'))
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [api])

  const visible = Boolean(alert && alert.id !== dismissedId)

  const dismiss = useCallback(() => {
    if (alert) {
      setDismissedId(alert.id)
    }
    void api
      ?.dismissClaudeSameIpSwitchAlert?.()
      .catch(() => console.warn('无法同步 Claude 账号切换提醒'))
  }, [alert, api])

  useEffect(() => {
    if (!visible) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        dismiss()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Node && cardRef.current && !cardRef.current.contains(target)) {
        dismiss()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [visible, dismiss])

  if (!visible || !alert) {
    return null
  }

  const openNetworkSettings = (): void => {
    dismiss()
    const { openSettingsPage, openSettingsTarget } = useAppStore.getState()
    openSettingsPage()
    openSettingsTarget({ pane: 'network-proxy', repoId: null, sectionId: 'claude-account-proxies' })
  }

  return (
    <Card
      ref={cardRef}
      role="status"
      data-testid="claude-same-ip-switch-notice"
      size="notice"
      className="w-full"
    >
      <div className="flex flex-row items-start justify-between gap-2 space-y-0 px-3.5 pt-3 pb-1.5">
        <div className="flex min-w-0 items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-foreground">
              {t(
                'components.notifications.claudeSameIpSwitchTitle',
                'Two accounts share the same IP'
              )}
            </p>
            <p className="text-2xs leading-4 text-muted-foreground">
              {t(
                'components.notifications.claudeSameIpSwitchBody',
                'Frequent switches between Claude accounts on the same IP may trigger security checks. Consider using a separate proxy for each account.'
              )}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost-muted"
          size="icon-xs"
          aria-label={t('components.notifications.closeClaudeSwitchNotice', 'Close')}
          title={t('components.notifications.closeClaudeSwitchNotice', 'Close')}
          data-testid="claude-same-ip-close-btn"
          onClick={dismiss}
          className="shrink-0"
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-3.5 pt-1 pb-3">
        <Button
          type="button"
          size="xs"
          variant="default"
          data-testid="claude-same-ip-bind-btn"
          onClick={openNetworkSettings}
        >
          <Settings2 className="size-3" aria-hidden />
          {t('components.notifications.claudeSameIpSwitchBind', 'Set up separate proxies')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          data-testid="claude-same-ip-ignore-btn"
          onClick={dismiss}
        >
          {t('components.notifications.claudeSameIpSwitchIgnore', 'Ignore this time')}
        </Button>
      </div>
    </Card>
  )
}

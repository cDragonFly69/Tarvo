import { AlertTriangle, X } from 'lucide-react'
import { useEffect } from 'react'
import type { ClaudeGuardAlert } from '../../../../../../shared/security/claude-guard-types'
import { useTranslate } from '@/i18n/use-translate'

export function NetworkClaudeGuardBanner({
  alerts,
  onDismiss
}: {
  alerts: readonly ClaudeGuardAlert[]
  onDismiss: () => void
}): React.JSX.Element | null {
  const t = useTranslate()

  useEffect(() => {
    if (alerts.length === 0) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onDismiss()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [alerts.length, onDismiss])

  if (alerts.length === 0) {
    return null
  }

  return (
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
      <div className="min-w-0 flex-1 space-y-1">
        {alerts.map((alert) => {
          const text =
            alert.kind === 'proxy-stalled'
              ? '代理已断开或无流量，已自动拦住 Claude 请求以保护您的网络与隐私；恢复代理后即可继续。'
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
  )
}

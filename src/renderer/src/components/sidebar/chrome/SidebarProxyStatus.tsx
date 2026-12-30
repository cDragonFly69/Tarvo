import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'

type ProxyStatus = 'protected' | 'unprotected' | 'paused'

/** The proxy's state beside the account; opens the network panel. */
export function SidebarProxyStatus(): React.JSX.Element | null {
  const t = useTranslate()
  const [status, setStatus] = useState<ProxyStatus | null>(null)

  useEffect(() => {
    const api = window.api?.settings?.managedNetwork
    if (!api) {
      return
    }
    let current = true
    const read = (): void =>
      void Promise.all([api.get(), api.getClaudeProxyGuardState?.()]).then(
        ([{ settings }, guard]) => {
          if (!current) {
            return
          }
          const configured = Boolean(settings.proxyUrl || settings.claudeProxy.url)
          setStatus(
            guard?.blocked
              ? 'paused'
              : !configured
                ? null
                : settings.strictProxy
                  ? 'protected'
                  : 'unprotected'
          )
        },
        (error: unknown) => {
          if (current) {
            setStatus(null)
            console.warn('Could not read proxy status', error)
          }
        }
      )
    read()
    const unsubscribe = api.onClaudeProxyGuardChange?.(read)
    window.addEventListener('focus', read)
    return () => {
      current = false
      unsubscribe?.()
      window.removeEventListener('focus', read)
    }
  }, [])

  const proxy = t('sidebar.proxyStatus.label', 'Proxy')
  const label = status
    ? {
        protected: t('sidebar.proxyStatus.protected', 'Strict proxy is on'),
        unprotected: t('sidebar.proxyStatus.unprotected', 'Strict proxy is off'),
        paused: t('sidebar.proxyStatus.paused', 'Claude is paused until the proxy is ready')
      }[status]
    : proxy
  return (
    <button
      type="button"
      data-sidebar-proxy-status={status ?? 'idle'}
      title={label}
      aria-label={label}
      onClick={() => {
        const store = useAppStore.getState()
        store.setRightSidebarTab('network')
        store.setRightSidebarOpen(true)
      }}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-xs text-muted-foreground transition-colors hover:bg-worktree-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {status && (
        <span
          aria-hidden
          className={cn(
            'size-1.5 rounded-full',
            status === 'protected' ? 'bg-status-success' : 'bg-status-warning'
          )}
        />
      )}
      {proxy}
    </button>
  )
}

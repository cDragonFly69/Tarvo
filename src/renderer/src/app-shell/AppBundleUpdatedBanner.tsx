import { useCallback, useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'

let dismissedInSession = false

export function resetAppBundleUpdatedDismissedForTest(): void {
  dismissedInSession = false
}

export function AppBundleUpdatedBanner(): React.JSX.Element | null {
  const t = useTranslate()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const appApi = window.api?.app
    if (!appApi?.onAppBundleUpdated || !appApi?.getAppBundleUpdatedState) {
      return
    }
    let active = true
    const showIfUpdated = (): void => {
      if (active && !dismissedInSession) {
        setVisible(true)
      }
    }
    const unsubscribe = appApi.onAppBundleUpdated(showIfUpdated)
    void appApi.getAppBundleUpdatedState().then((updated) => {
      if (updated) {
        showIfUpdated()
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const restart = useCallback(() => {
    void window.api?.app?.relaunchForUpdatedBundle?.()
  }, [])

  const dismiss = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    dismissedInSession = true
    setVisible(false)
  }, [])

  if (!visible) {
    return null
  }

  return (
    <div
      data-restart-notice-layer=""
      className="pointer-events-none absolute inset-x-0 bottom-full z-20 px-2 pb-1.5"
    >
      <div
        role="status"
        aria-live="polite"
        data-testid="restart-notice-card"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        className="pointer-events-auto rounded-xl border border-border/80 bg-popover p-2.5 text-popover-foreground shadow-[0_8px_24px_-4px_rgba(0,0,0,0.10),0_2px_6px_-1px_rgba(0,0,0,0.05)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none dark:border-white/10 dark:shadow-[0_10px_28px_-4px_rgba(0,0,0,0.45),0_2px_8px_-1px_rgba(0,0,0,0.28)]"
      >
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
          />
          <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold leading-tight text-popover-foreground">
            {t('auto.App.appBundleUpdatedTitle', 'Update ready')}
          </p>
        </div>
        <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">
          {t('auto.App.appBundleUpdatedDescription', 'Restart to apply the latest update')}
        </p>
        <div className="mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={restart}
            className="inline-flex h-7 flex-1 items-center justify-center rounded-lg bg-primary px-2.5 text-[12px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('auto.App.appBundleUpdatedRestart', 'Restart now')}
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex h-7 shrink-0 items-center justify-center rounded-lg px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('auto.App.appBundleUpdatedLater', 'Later')}
          </button>
        </div>
      </div>
    </div>
  )
}

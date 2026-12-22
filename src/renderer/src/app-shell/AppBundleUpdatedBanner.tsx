import { useCallback, useEffect, useState } from 'react'
import { RotateCw, X } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          role="status"
          data-testid="restart-notice-pill"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className="pointer-events-auto inline-flex h-6 min-w-0 max-w-full shrink items-center overflow-hidden rounded-full border border-emerald-500/25 bg-emerald-500/10 text-xs font-medium text-emerald-700 shadow-xs transition-[opacity,transform,background-color] duration-200 ease-out motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300"
        >
          <button
            type="button"
            onClick={restart}
            className="inline-flex h-full min-w-0 items-center gap-1.5 pl-2.5 pr-1.5 whitespace-nowrap transition-colors hover:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:hover:bg-emerald-400/15"
          >
            <RotateCw className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{t('auto.App.appBundleUpdated', 'Restart to update')}</span>
          </button>
          <button
            type="button"
            aria-label={t('auto.App.appBundleUpdatedDismiss', 'Dismiss')}
            onClick={dismiss}
            className="inline-flex h-full shrink-0 items-center justify-center pr-2 pl-0.5 text-emerald-700/70 transition-colors hover:text-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:text-emerald-300/70 dark:hover:text-emerald-100"
          >
            <X className="size-3" aria-hidden />
          </button>
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {t('auto.App.appBundleUpdatedTooltip', 'A new version is ready. Click to restart.')}
      </TooltipContent>
    </Tooltip>
  )
}

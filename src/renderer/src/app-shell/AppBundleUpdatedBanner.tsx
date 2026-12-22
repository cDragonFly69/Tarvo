import { useCallback, useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'

export function AppBundleUpdatedBanner(): React.JSX.Element | null {
  const t = useTranslate()
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let active = true
    const showIfUpdated = (): void => {
      if (active) {
        setVisible(true)
      }
    }
    const unsubscribe = window.api.app.onAppBundleUpdated(showIfUpdated)
    void window.api.app.getAppBundleUpdatedState().then((updated) => {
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
    void window.api.app.relaunchForUpdatedBundle()
  }, [])
  if (!visible) {
    return null
  }
  return (
    <div
      role="status"
      className="flex min-h-9 shrink-0 items-center gap-3 border-b border-amber-500/20 bg-amber-500/10 px-4 text-xs text-foreground"
    >
      <span className="min-w-0 flex-1">
        {t(
          'auto.App.appBundleUpdated',
          'Tavro app files were updated on disk. Restart to load the new version cleanly.'
        )}
      </span>
      <button
        type="button"
        className="shrink-0 font-medium text-amber-700 hover:underline dark:text-amber-300"
        onClick={restart}
      >
        {t('auto.App.appBundleUpdatedRestart', 'Restart now')}
      </button>
      <button
        type="button"
        aria-label={t('auto.App.appBundleUpdatedDismiss', 'Dismiss')}
        className="shrink-0 px-1 text-muted-foreground hover:text-foreground"
        onClick={() => setVisible(false)}
      >
        ×
      </button>
    </div>
  )
}

import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

/** Shown only after the user defers the white/black restart card via "Later", so Restart stays reachable. */
export function SidebarDeferredRestartBar({
  onRestart
}: {
  onRestart: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [dismissed, setDismissed] = useState(false)
  if (dismissed) {
    return null
  }
  const dismiss = t('sidebar.update.barDismiss', 'Hide this reminder')
  return (
    <div
      role="status"
      data-sidebar-update-bar=""
      className="my-1.5 flex h-9 items-center gap-1 rounded-lg bg-status-warning-background pr-1 pl-2.5 text-[13px]"
    >
      <span className="min-w-0 flex-1 truncate">
        {t('sidebar.update.barInstalled', 'New version installed')}
      </span>
      <Button
        type="button"
        size="xs"
        variant="warning-link"
        className="shrink-0"
        onClick={onRestart}
      >
        {t('sidebar.update.restartNow', 'Restart')}
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={dismiss}
        title={dismiss}
        onClick={() => setDismissed(true)}
      >
        <X className="size-3.5" aria-hidden />
      </Button>
    </div>
  )
}

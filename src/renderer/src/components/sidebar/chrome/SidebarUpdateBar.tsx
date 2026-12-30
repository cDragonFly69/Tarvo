import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { SidebarAppUpdate } from './use-sidebar-app-update'

/** Dismissing hides this announcement only; the dot on Settings stays until the update is done. */
export function SidebarUpdateBar({
  update
}: {
  update: SidebarAppUpdate
}): React.JSX.Element | null {
  const t = useTranslate()
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  if (dismissedKey === update.key) {
    return null
  }
  const dismiss = t('sidebar.update.barDismiss', 'Hide this reminder')
  return (
    <div
      role="status"
      data-sidebar-update-bar=""
      className="my-1.5 flex h-9 items-center gap-1 rounded-lg bg-status-warning-background pr-1 pl-2.5 text-[13px]"
    >
      <span className="min-w-0 flex-1 truncate">{update.label}</span>
      {update.action ? (
        <Button
          type="button"
          size="xs"
          variant="warning-link"
          className="shrink-0"
          onClick={update.action.run}
        >
          {update.action.label}
        </Button>
      ) : null}
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={dismiss}
        title={dismiss}
        onClick={() => setDismissedKey(update.key)}
      >
        <X className="size-3.5" aria-hidden />
      </Button>
    </div>
  )
}

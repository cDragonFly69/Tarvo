import { RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  useAppBundleUpdatedPending,
  useHasPendingAppUpdate
} from '@/app-shell/updates/use-pending-app-update'

/** Matches the sidebar gear update dot inside Settings -> General navigation. */
export function GeneralUpdateNavDot(): React.JSX.Element | null {
  const hasPendingUpdate = useHasPendingAppUpdate()
  if (!hasPendingUpdate) {
    return null
  }
  return (
    <span
      aria-hidden
      data-settings-general-update-dot=""
      className="ml-auto size-2 shrink-0 rounded-full bg-status-warning"
    />
  )
}

/** Matches the sidebar gear update dot on the About / Updates group heading inside General settings. */
export function GeneralAboutUpdateTitle({ label }: { label: string }): React.JSX.Element {
  const hasPendingUpdate = useHasPendingAppUpdate()
  return (
    <span className="inline-flex items-center gap-2">
      <span>{label}</span>
      {hasPendingUpdate ? (
        <span
          aria-hidden
          data-settings-about-update-dot=""
          className="size-2 shrink-0 rounded-full bg-status-warning"
        />
      ) : null}
    </span>
  )
}

/** Surfaces a direct restart button inside General -> About when a newer local bundle awaits restart. */
export function InstalledBundleRestartRow({
  pending
}: {
  pending?: boolean
} = {}): React.JSX.Element | null {
  const t = useTranslate()
  const observedBundleUpdated = useAppBundleUpdatedPending(pending === undefined)
  const bundleUpdated = pending ?? observedBundleUpdated
  if (!bundleUpdated) {
    return null
  }
  return (
    <div
      data-settings-bundle-restart-row=""
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-status-warning-background px-3 py-2 text-xs"
    >
      <span className="inline-flex min-w-0 items-center gap-2 font-medium text-foreground">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-status-warning" />
        <span className="truncate">
          {t('sidebar.update.barInstalled', 'New version installed')}
        </span>
      </span>
      <Button
        type="button"
        size="xs"
        onClick={() => void window.api?.app?.relaunchForUpdatedBundle?.()}
        className="shrink-0"
      >
        <RotateCw className="size-3.5" aria-hidden />
        {t('sidebar.update.restartPill', 'Restart to update')}
      </Button>
    </div>
  )
}

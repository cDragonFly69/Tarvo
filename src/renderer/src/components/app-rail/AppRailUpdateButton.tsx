import { useState } from 'react'
import { ArrowDownToLine, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { savePendingPostUpdateNotes } from '@/components/maintenance/update-card/post-update-changelog-storage'

const PROGRESS_RADIUS = 15
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RADIUS

export function AppRailUpdateButton(): React.JSX.Element | null {
  const t = useTranslate()
  const status = useAppStore((s) => s.updateStatus)
  const changelog = useAppStore((s) => s.updateChangelog)
  const [pending, setPending] = useState(false)
  const retryableError = status.state === 'error' && status.version && status.retryable !== false
  const downloading = status.state === 'downloading'
  const installing = status.state === 'downloaded' && status.installing === true
  const installReady =
    status.state === 'downloaded' || (retryableError && status.retryAction === 'install')
  if (
    !(
      (status.state === 'available' && !status.externallyManaged) ||
      downloading ||
      installReady ||
      retryableError
    )
  ) {
    return null
  }

  const percent =
    downloading && Number.isFinite(status.percent)
      ? Math.max(0, Math.min(100, Math.round(status.percent)))
      : 0
  const busy = pending || downloading || installing
  const title = installing
    ? t('appRail.updates.installingTitle', '正在安装更新并重启…')
    : downloading
      ? t('appRail.updates.downloadingTitle', '正在下载 v{{version}} ({{percent}}%)', {
          version: status.version,
          percent
        })
      : installReady
        ? t('appRail.updates.readyHint', '点击立即安装并重启 Tavro')
        : status.state === 'error'
          ? t('auto.components.UpdateCard.48565a32bc', 'Retry Download')
          : t('appRail.updates.availableHint', '点击下载并自动安装重启')

  const handleClick = (): void => {
    if (busy) {
      return
    }
    setPending(true)
    const version = 'version' in status ? status.version : undefined
    if (version) {
      savePendingPostUpdateNotes({
        version,
        title: changelog?.release.title,
        description: changelog?.release.description,
        releaseNotesUrl: changelog?.release.releaseNotesUrl
      })
    }
    const request = installReady
      ? window.api.updater.quitAndInstall()
      : window.api.updater.download({ installAfterDownload: true })
    void request
      .catch((error: unknown) => {
        toast.error(
          installReady
            ? t('appRail.updates.installFailed', '自动安装更新失败，请点击重试')
            : t('appRail.updates.downloadFailed', '开始下载更新失败'),
          { description: error instanceof Error ? error.message : String(error) }
        )
      })
      .finally(() => setPending(false))
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="app-rail"
          size="icon-navigation"
          onClick={handleClick}
          aria-disabled={busy}
          aria-label={title}
          data-app-update-state={status.state}
          className="relative"
        >
          {downloading ? (
            <svg
              className="pointer-events-none absolute size-9 -rotate-90"
              viewBox="0 0 36 36"
              role="progressbar"
              aria-label={title}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <circle
                cx="18"
                cy="18"
                r={PROGRESS_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.2"
                strokeWidth="2"
              />
              <circle
                cx="18"
                cy="18"
                r={PROGRESS_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={PROGRESS_CIRCUMFERENCE}
                strokeDashoffset={PROGRESS_CIRCUMFERENCE * (1 - percent / 100)}
              />
            </svg>
          ) : null}
          {installing || pending ? (
            <LoadingSpinner className="size-5" />
          ) : installReady ? (
            <RefreshCw className="size-5" aria-hidden />
          ) : (
            <ArrowDownToLine className="size-5" aria-hidden />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={6}>
        {title}
      </TooltipContent>
    </Tooltip>
  )
}

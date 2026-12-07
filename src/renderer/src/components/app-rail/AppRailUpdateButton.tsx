import React, { useEffect, useRef } from 'react'
import { ArrowDownToLine, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { savePendingPostUpdateNotes } from '@/components/maintenance/update-card/post-update-changelog-storage'

const PROGRESS_RADIUS = 15
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RADIUS

/** Codex-style left-rail update button: click to download, auto-install, and restart. */
export function AppRailUpdateButton(): React.JSX.Element | null {
  const t = useTranslate()
  const updateStatus = useAppStore((s) => s.updateStatus)
  const autoInstallArmedRef = useRef(false)
  const autoInstallTriggeredVersionRef = useRef<string | null>(null)
  const latestChangelogRef = useRef<{
    version: string
    title?: string
    description?: string
    releaseNotesUrl?: string
  } | null>(null)

  if (updateStatus.state === 'available') {
    latestChangelogRef.current = {
      version: updateStatus.version,
      title: updateStatus.changelog?.release.title,
      description: updateStatus.changelog?.release.description,
      releaseNotesUrl: updateStatus.changelog?.release.releaseNotesUrl ?? updateStatus.releaseUrl
    }
  }

  useEffect(() => {
    if (
      updateStatus.state === 'idle' ||
      updateStatus.state === 'not-available' ||
      updateStatus.state === 'checking'
    ) {
      autoInstallArmedRef.current = false
      autoInstallTriggeredVersionRef.current = null
      return
    }
    if (
      updateStatus.state === 'downloaded' &&
      !updateStatus.installing &&
      autoInstallArmedRef.current &&
      autoInstallTriggeredVersionRef.current !== updateStatus.version
    ) {
      autoInstallTriggeredVersionRef.current = updateStatus.version
      const saved =
        latestChangelogRef.current?.version === updateStatus.version
          ? latestChangelogRef.current
          : { version: updateStatus.version, releaseNotesUrl: updateStatus.releaseUrl }
      savePendingPostUpdateNotes(saved)
      void window.api.updater.quitAndInstall().catch((error: unknown) => {
        autoInstallArmedRef.current = false
        autoInstallTriggeredVersionRef.current = null
        toast.error(t('appRail.updates.installFailed', '自动安装更新失败，请点击重试'), {
          description: error instanceof Error ? error.message : String(error)
        })
      })
    }
  }, [updateStatus, t])

  const isVisible =
    (updateStatus.state === 'available' && !updateStatus.externallyManaged) ||
    updateStatus.state === 'downloading' ||
    updateStatus.state === 'downloaded' ||
    (updateStatus.state === 'error' &&
      updateStatus.retryAction === 'install' &&
      updateStatus.retryable !== false)

  if (!isVisible) {
    return null
  }

  const isDownloading = updateStatus.state === 'downloading'
  const isInstalling = updateStatus.state === 'downloaded' && updateStatus.installing === true
  const isReadyToInstall =
    (updateStatus.state === 'downloaded' && !isInstalling) || updateStatus.state === 'error'
  const percent = isDownloading ? Math.max(0, Math.min(100, Math.round(updateStatus.percent))) : 0
  const dashOffset = PROGRESS_CIRCUMFERENCE * (1 - percent / 100)

  const handleClick = (): void => {
    if (isDownloading || isInstalling) {
      return
    }
    if (updateStatus.state === 'available') {
      savePendingPostUpdateNotes({
        version: updateStatus.version,
        title: updateStatus.changelog?.release.title,
        description: updateStatus.changelog?.release.description,
        releaseNotesUrl: updateStatus.changelog?.release.releaseNotesUrl ?? updateStatus.releaseUrl
      })
      autoInstallArmedRef.current = true
      autoInstallTriggeredVersionRef.current = null
      void window.api.updater.download().catch((error: unknown) => {
        autoInstallArmedRef.current = false
        toast.error(t('appRail.updates.downloadFailed', '开始下载更新失败'), {
          description: error instanceof Error ? error.message : String(error)
        })
      })
      return
    }
    if (isReadyToInstall) {
      const targetVersion =
        updateStatus.state === 'downloaded'
          ? updateStatus.version
          : (updateStatus.version ?? latestChangelogRef.current?.version)
      if (targetVersion) {
        savePendingPostUpdateNotes(
          latestChangelogRef.current?.version === targetVersion
            ? latestChangelogRef.current
            : {
                version: targetVersion,
                releaseNotesUrl:
                  updateStatus.state === 'downloaded' ? updateStatus.releaseUrl : undefined
              }
        )
      }
      void window.api.updater.quitAndInstall().catch((error: unknown) => {
        toast.error(t('appRail.updates.installFailed', '自动安装更新失败，请点击重试'), {
          description: error instanceof Error ? error.message : String(error)
        })
      })
    }
  }

  let tooltipTitle = ''
  let tooltipSubtitle = ''
  if (updateStatus.state === 'available') {
    tooltipTitle = t('appRail.updates.availableTitle', '发现新版本 v{{version}}', {
      version: updateStatus.version
    })
    tooltipSubtitle = t('appRail.updates.availableHint', '点击下载并自动安装重启')
  } else if (isDownloading) {
    tooltipTitle = t('appRail.updates.downloadingTitle', '正在下载 v{{version}} ({{percent}}%)', {
      version: updateStatus.version,
      percent
    })
    tooltipSubtitle = t('appRail.updates.downloadingHint', '下载完成后将自动安装并重启')
  } else if (isInstalling) {
    tooltipTitle = t('appRail.updates.installingTitle', '正在安装更新并重启…')
    tooltipSubtitle = t('appRail.updates.installingHint', '请稍候')
  } else {
    tooltipTitle = t('appRail.updates.readyTitle', '更新已就绪')
    tooltipSubtitle = t('appRail.updates.readyHint', '点击立即安装并重启 Tavro')
  }

  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={handleClick}
          disabled={isDownloading || isInstalling}
          aria-label={tooltipTitle}
          className={[
            'relative flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isReadyToInstall
              ? 'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/40 hover:bg-emerald-500/25 dark:bg-emerald-400/20 dark:text-emerald-300'
              : 'bg-sky-500/15 text-sky-600 ring-1 ring-sky-500/35 hover:bg-sky-500/25 dark:bg-sky-400/20 dark:text-sky-300',
            isDownloading || isInstalling ? 'cursor-wait' : 'cursor-pointer'
          ].join(' ')}
        >
          {isDownloading ? (
            <svg
              className="pointer-events-none absolute inset-0 size-9 -rotate-90"
              viewBox="0 0 36 36"
              aria-hidden
            >
              <circle
                cx="18"
                cy="18"
                r={PROGRESS_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.2"
                strokeWidth="2.5"
              />
              <circle
                cx="18"
                cy="18"
                r={PROGRESS_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={PROGRESS_CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
              />
            </svg>
          ) : null}
          {isInstalling ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : isReadyToInstall ? (
            <RefreshCw className="size-4" aria-hidden />
          ) : (
            <ArrowDownToLine className="size-4" aria-hidden />
          )}
          {updateStatus.state === 'available' ? (
            <span
              aria-hidden
              className="absolute top-0.5 right-0.5 size-2 rounded-full bg-sky-500 ring-2 ring-worktree-sidebar"
            />
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{tooltipTitle}</span>
          <span className="text-[11px] opacity-80">{tooltipSubtitle}</span>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

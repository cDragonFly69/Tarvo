import { useState } from 'react'
import { ArrowDownToLine, Loader2, RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { savePendingPostUpdateNotes } from '@/components/maintenance/update-card/post-update-changelog-storage'

/**
 * Interactive app-update prompt shown in the sidebar footer when a new Tavro version is available,
 * downloading, ready to install, or failed with retry.
 */
export function SidebarUpdateBanner(): React.JSX.Element | null {
  const t = useTranslate()
  const status = useAppStore((s) => s.updateStatus)
  const changelog = useAppStore((s) => s.updateChangelog)
  const [pending, setPending] = useState(false)
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null)

  if (!status) {
    return null
  }

  const retryableError = status.state === 'error' && status.version && status.retryable !== false
  const downloading = status.state === 'downloading'
  const installing = status.state === 'downloaded' && status.installing === true
  const installReady =
    status.state === 'downloaded' || (retryableError && status.retryAction === 'install')
  const available = status.state === 'available' && !status.externallyManaged

  if (!(available || downloading || installReady || retryableError)) {
    return null
  }

  const version = 'version' in status ? (status.version ?? '') : ''
  if (available && !downloading && !installReady && dismissedVersion === version && version) {
    return null
  }

  const percent =
    downloading && Number.isFinite(status.percent)
      ? Math.max(0, Math.min(100, Math.round(status.percent)))
      : 0
  const busy = pending || downloading || installing

  const label = installing
    ? t('appRail.updates.installingTitle', '正在安装更新并重启…')
    : downloading
      ? t('appRail.updates.downloadingShort', '正在下载 v{{version}} ({{percent}}%)', {
          version,
          percent
        })
      : installReady
        ? t('appRail.updates.readyShort', 'v{{version}} 已就绪', { version })
        : status.state === 'error'
          ? t('appRail.updates.failedShort', '更新失败')
          : t('appRail.updates.availableShort', '新版本 v{{version}} 可用', { version })

  const actionLabel = installReady
    ? t('appRail.updates.restartNow', '重启安装')
    : status.state === 'error'
      ? t('common.retry', '重试')
      : t('appRail.updates.updateNow', '更新')

  const handleAction = (): void => {
    if (busy) {
      return
    }
    setPending(true)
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
    <div
      data-sidebar-update-banner={status.state}
      className={cn(
        'relative mx-2 mt-2 mb-1 overflow-hidden rounded-[10px] border px-2.5 py-2 transition-colors',
        installReady
          ? 'border-emerald-500/30 bg-emerald-500/10'
          : status.state === 'error'
            ? 'border-destructive/30 bg-destructive/10'
            : 'border-worktree-sidebar-border bg-worktree-sidebar-accent/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
      )}
    >
      <div className="flex items-center gap-2">
        <span className="flex shrink-0 items-center justify-center" aria-hidden>
          {busy ? (
            <Loader2 className="size-3.5 animate-spin text-primary" />
          ) : installReady ? (
            <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]" />
          ) : status.state === 'error' ? (
            <span className="size-2 rounded-full bg-destructive" />
          ) : (
            <span className="size-2 rounded-full bg-[#0a84ff] shadow-[0_0_8px_rgba(10,132,255,0.75)]" />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-worktree-sidebar-foreground">
          {label}
        </span>
        {!busy ? (
          <button
            type="button"
            onClick={handleAction}
            className={cn(
              'inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors',
              installReady
                ? 'bg-emerald-500 text-black hover:bg-emerald-400'
                : 'bg-primary text-primary-foreground hover:bg-primary/90'
            )}
          >
            {installReady ? (
              <RefreshCw className="size-3" aria-hidden />
            ) : (
              <ArrowDownToLine className="size-3" aria-hidden />
            )}
            <span>{actionLabel}</span>
          </button>
        ) : null}
        {available && !busy && version ? (
          <button
            type="button"
            onClick={() => setDismissedVersion(version)}
            aria-label={t('common.dismiss', '稍后提醒')}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-worktree-sidebar-foreground/50 transition-colors hover:bg-worktree-sidebar-foreground/10 hover:text-worktree-sidebar-foreground"
          >
            <X className="size-3" aria-hidden />
          </button>
        ) : null}
      </div>
      {downloading ? (
        <div
          className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-worktree-sidebar-foreground/10"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-[#0a84ff] transition-[width] duration-200 ease-out"
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}
    </div>
  )
}

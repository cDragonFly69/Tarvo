import { useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { savePendingPostUpdateNotes } from '@/components/maintenance/update-card/post-update-changelog-storage'
import type { AppBundleRestartPrompt } from './use-app-bundle-restart-prompt'

export type SidebarAppUpdate = {
  /** One announcement; a newer version or a finished download announces again after a dismissal. */
  key: string
  label: string
  action: { label: string; run: () => void } | null
}

/** The newest build this window can move to, installed beside it or offered by the updater. */
export function useSidebarAppUpdate(
  restartPrompt: AppBundleRestartPrompt
): SidebarAppUpdate | null {
  const t = useTranslate()
  const status = useAppStore((s) => s.updateStatus)
  const changelog = useAppStore((s) => s.updateChangelog)
  const [pending, setPending] = useState(false)
  const restart = t('sidebar.update.restartNow', 'Restart')

  if (restartPrompt.pending) {
    return {
      key: 'installed',
      label: t('sidebar.update.barInstalled', 'New version installed'),
      action: { label: restart, run: () => restartPrompt.setOpen(true) }
    }
  }

  const start = (install: boolean, version: string): void => {
    setPending(true)
    savePendingPostUpdateNotes({
      version,
      title: changelog?.release.title,
      description: changelog?.release.description,
      releaseNotesUrl: changelog?.release.releaseNotesUrl
    })
    const request = install
      ? window.api.updater.quitAndInstall()
      : window.api.updater.download({ installAfterDownload: true })
    void request
      .catch((error: unknown) => {
        toast.error(
          install
            ? t('appRail.updates.installFailed', '自动安装更新失败，请点击重试')
            : t('appRail.updates.downloadFailed', '开始下载更新失败'),
          { description: error instanceof Error ? error.message : String(error) }
        )
      })
      .finally(() => setPending(false))
  }

  switch (status.state) {
    case 'available':
      return status.externallyManaged
        ? null
        : {
            key: `available:${status.version}`,
            label: t('sidebar.update.barAvailable', 'New version available'),
            action: pending
              ? null
              : {
                  label: t('sidebar.update.barUpdate', 'Update'),
                  run: () => start(false, status.version)
                }
          }
    case 'downloading':
      return {
        key: `available:${status.version}`,
        label: t('sidebar.update.barDownloading', 'Downloading update {{percent}}%', {
          percent: Math.max(0, Math.min(100, Math.round(status.percent) || 0))
        }),
        action: null
      }
    case 'downloaded':
      return {
        key: `downloaded:${status.version}`,
        label: status.installing
          ? t('appRail.updates.installingTitle', '正在安装更新并重启…')
          : t('sidebar.update.barReady', 'Update ready'),
        action:
          status.installing || pending
            ? null
            : { label: restart, run: () => start(true, status.version) }
      }
    case 'error': {
      const { version } = status
      if (!version || status.retryable === false) {
        return null
      }
      return {
        key: `error:${version}`,
        label: t('sidebar.update.barFailed', 'Update failed'),
        action: pending
          ? null
          : {
              label: t('auto.components.UpdateCard.48565a32bc', 'Retry Download'),
              run: () => start(status.retryAction === 'install', version)
            }
      }
    }
    default:
      return null
  }
}

import React, { useEffect, useState } from 'react'
import { ExternalLink, Loader2, Sparkles } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { compareAppVersions } from '../../../../../shared/app-lifecycle/identity/app-version'
import {
  getReleaseNotesUrlForVersion,
  normalizeTagToVersion
} from '../../../../../shared/updater/release-channel'
import {
  clearPendingPostUpdateNotes,
  readLastSeenAppVersion,
  readPendingPostUpdateNotes,
  writeLastSeenAppVersion
} from './post-update-changelog-storage'

type PostUpdateModalState = {
  version: string
  title: string
  description: string
  releaseNotesUrl: string
  loading: boolean
}

/** Shows a dismissible What's New dialog once after Tavro restarts into a newer version. */
export function PostUpdateChangelogDialog(): React.JSX.Element | null {
  const t = useTranslate()
  const [modalState, setModalState] = useState<PostUpdateModalState | null>(null)

  useEffect(() => {
    let active = true
    void window.api.updater
      .getVersion()
      .then((rawVersion) => {
        if (!active) {
          return
        }
        const currentVersion = normalizeTagToVersion(rawVersion).trim()
        if (!currentVersion || currentVersion === 'web') {
          return
        }
        const pending = readPendingPostUpdateNotes()
        const lastSeen = readLastSeenAppVersion()
        const pendingMatchesCurrent =
          pending !== null && normalizeTagToVersion(pending.version) === currentVersion
        const upgradedFromPrevious =
          lastSeen !== null && compareAppVersions(currentVersion, lastSeen) > 0

        if (!pendingMatchesCurrent && !upgradedFromPrevious) {
          if (!lastSeen) {
            writeLastSeenAppVersion(currentVersion)
          }
          return
        }

        const initialTitle = pending?.title?.trim() || `Tavro v${currentVersion}`
        const initialDescription = pending?.description?.trim() ?? ''
        const initialUrl =
          pending?.releaseNotesUrl?.trim() || getReleaseNotesUrlForVersion(currentVersion)

        setModalState({
          version: currentVersion,
          title: initialTitle,
          description: initialDescription,
          releaseNotesUrl: initialUrl,
          loading: initialDescription.length === 0
        })

        if (initialDescription.length === 0) {
          void window.api.updater
            .getReleaseNotes(currentVersion)
            .then((release) => {
              if (!active) {
                return
              }
              setModalState((prev) => {
                if (!prev || prev.version !== currentVersion) {
                  return prev
                }
                return {
                  version: currentVersion,
                  title: release?.title?.trim() || prev.title,
                  description: release?.description?.trim() || prev.description,
                  releaseNotesUrl: release?.releaseNotesUrl?.trim() || prev.releaseNotesUrl,
                  loading: false
                }
              })
            })
            .catch(() => {
              if (!active) {
                return
              }
              setModalState((prev) => (prev ? { ...prev, loading: false } : null))
            })
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [])

  if (!modalState) {
    return null
  }

  const handleClose = (): void => {
    writeLastSeenAppVersion(modalState.version)
    clearPendingPostUpdateNotes()
    setModalState(null)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          handleClose()
        }
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-sky-500" aria-hidden />
            <span>
              {t('updates.postUpdate.title', '已更新至 v{{version}}', {
                version: modalState.version
              })}
            </span>
          </DialogTitle>
          <DialogDescription>{modalState.title}</DialogDescription>
        </DialogHeader>

        <div className="scrollbar-sleek max-h-72 overflow-y-auto rounded-md border border-border/70 bg-muted/30 p-3.5 text-sm leading-relaxed text-foreground">
          {modalState.loading ? (
            <div className="flex items-center gap-2 py-4 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              <span>{t('updates.postUpdate.loading', '正在加载本次更新内容…')}</span>
            </div>
          ) : modalState.description ? (
            <div className="whitespace-pre-wrap break-words">{modalState.description}</div>
          ) : (
            <p className="text-muted-foreground">
              {t(
                'updates.postUpdate.empty',
                '本次版本已完成安装并重启，可点击下方链接查看完整发布说明。'
              )}
            </p>
          )}
        </div>

        <DialogFooter className="flex items-center justify-between gap-2 sm:justify-between">
          <a
            href={modalState.releaseNotesUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={openAppHttpLinkFromAnchor}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <span>{t('updates.postUpdate.viewReleaseNotes', '查看完整发布说明')}</span>
            <ExternalLink className="size-3" aria-hidden />
          </a>
          <Button type="button" onClick={handleClose}>
            {t('updates.postUpdate.close', '开始使用')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

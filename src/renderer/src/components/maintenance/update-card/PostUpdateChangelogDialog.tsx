import React, { useEffect, useState } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'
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
import { cn } from '@/lib/class-names'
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
  description: string
  releaseNotesUrl: string
  loading: boolean
}

type ChangelogEntry = {
  lead?: string
  text: string
}

const ENTRY_DOT_TONES = ['bg-sky-500', 'bg-violet-500', 'bg-emerald-500'] as const

function splitDisplayVersion(version: string): { base: string; badge: string | null } {
  const dashIndex = version.indexOf('-')
  if (dashIndex <= 0) {
    return { base: version, badge: null }
  }
  const base = version.slice(0, dashIndex)
  const suffix = version.slice(dashIndex + 1).trim()
  const localMatch = /^local\.\d+\.([0-9a-z]+)$/i.exec(suffix)
  if (localMatch?.[1]) {
    return { base, badge: localMatch[1].slice(0, 7) }
  }
  return { base, badge: suffix.length > 14 ? suffix.slice(0, 14) : suffix }
}

function parseChangelogEntries(description: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  for (const rawLine of description.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed || /^#{1,6}\s+/.test(trimmed) || /^[-*_]{3,}$/.test(trimmed)) {
      continue
    }
    const cleaned = trimmed.replace(/^(?:[-*•+]|\d+\.)\s+/, '').trim()
    if (!cleaned) {
      continue
    }
    const boldLead = /^\*\*([^*]+)\*\*\s*[:：\-—]?\s*(.+)$/.exec(cleaned)
    if (boldLead?.[1] && boldLead[2]) {
      entries.push({ lead: boldLead[1].trim(), text: boldLead[2].trim() })
      continue
    }
    const plain = cleaned.replaceAll('**', '').trim()
    const colonLead = /^([^:：]{2,28})[:：]\s*(.+)$/.exec(plain)
    if (colonLead?.[1] && colonLead[2]) {
      entries.push({ lead: colonLead[1].trim(), text: colonLead[2].trim() })
      continue
    }
    entries.push({ text: plain })
  }
  return entries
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

        const initialDescription = pending?.description?.trim() ?? ''
        const initialUrl =
          pending?.releaseNotesUrl?.trim() || getReleaseNotesUrlForVersion(currentVersion)

        setModalState({
          version: currentVersion,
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

  const { base: displayVersion, badge: buildBadge } = splitDisplayVersion(modalState.version)
  const entries = modalState.description ? parseChangelogEntries(modalState.description) : []
  const hasBody = modalState.loading || entries.length > 0

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          handleClose()
        }
      }}
    >
      <DialogContent className="gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[420px]">
        <DialogHeader className={cn('px-5 pt-5 pr-12', hasBody ? 'pb-4' : 'pb-5')}>
          <DialogTitle className="flex items-center gap-3 text-base font-semibold tracking-tight">
            <span
              aria-hidden
              className="grid size-8.5 shrink-0 place-items-center rounded-[10px] bg-primary text-primary-foreground shadow-xs"
            >
              <svg width="18" height="18" viewBox="0 0 64 64" fill="none">
                <path fill="currentColor" d="M12 14h40l-4 12H38v26H26V26H12V14Z" />
              </svg>
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="whitespace-nowrap">
                {t('updates.postUpdate.title', '已更新至 v{{version}}', {
                  version: displayVersion
                })}
              </span>
              {buildBadge ? (
                <span className="rounded-full border border-border/80 bg-muted px-2 py-0.5 font-mono text-[11px] font-medium leading-none text-muted-foreground">
                  {buildBadge}
                </span>
              ) : null}
            </span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('updates.postUpdate.title', '已更新至 v{{version}}', {
              version: displayVersion
            })}
          </DialogDescription>
        </DialogHeader>

        {modalState.loading ? (
          <div className="flex items-center gap-2 border-t border-border/65 px-5 py-4 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            <span>{t('updates.postUpdate.loading', '正在加载本次更新内容…')}</span>
          </div>
        ) : entries.length > 0 ? (
          <ul className="scrollbar-sleek max-h-64 divide-y divide-border/65 overflow-y-auto px-5 pb-4">
            {entries.map((entry, index) => (
              <li
                key={`${index}:${entry.lead ?? ''}:${entry.text.slice(0, 24)}`}
                className="flex items-start gap-2.5 py-2.5 text-[13px] leading-relaxed first:border-t first:border-border/65"
              >
                <span
                  aria-hidden
                  className={cn(
                    'mt-2 size-1.5 shrink-0 rounded-full',
                    ENTRY_DOT_TONES[index % ENTRY_DOT_TONES.length]
                  )}
                />
                <div className="min-w-0 break-words">
                  {entry.lead ? (
                    <>
                      <strong className="font-semibold text-foreground">{entry.lead}</strong>{' '}
                      <span className="text-muted-foreground">{entry.text}</span>
                    </>
                  ) : (
                    <span className="text-foreground/90">{entry.text}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        <DialogFooter className="flex flex-row items-center justify-between gap-3 border-t border-border/75 bg-muted/30 px-5 py-3 sm:justify-between">
          <a
            href={modalState.releaseNotesUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={openAppHttpLinkFromAnchor}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>{t('updates.postUpdate.viewReleaseNotesShort', '发布说明')}</span>
            <ExternalLink className="size-3" aria-hidden />
          </a>
          <Button type="button" size="sm" onClick={handleClose}>
            {t('updates.postUpdate.close', '开始使用')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

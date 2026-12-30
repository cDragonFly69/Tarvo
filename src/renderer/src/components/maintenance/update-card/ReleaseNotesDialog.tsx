import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { ExternalLink, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { ReleaseNotesSectionList } from './ReleaseNotesSectionList'
import type { StructuredReleaseNotes } from './release-notes-structured'
import type { ChangelogDisplayPolicy } from './startup-changelog-policy'

const POLICY_OPTIONS: readonly ChangelogDisplayPolicy[] = ['on-update', 'always', 'off']
const FADE_EDGE_PX = 4

function changelogPolicyLabel(
  policy: ChangelogDisplayPolicy,
  t: ReturnType<typeof useTranslate>
): string {
  if (policy === 'on-update') {
    return t('updates.startupChangelog.policyOnUpdate', 'After updates')
  }
  return policy === 'always'
    ? t('updates.startupChangelog.policyAlways', 'Every launch')
    : t('updates.startupChangelog.policyOff', 'Never')
}

function useScrollEdgeFades(open: boolean, depsKey: string) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [fades, setFades] = useState({ top: false, bottom: false })

  const updateFades = useCallback(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    const top = el.scrollTop > FADE_EDGE_PX
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > FADE_EDGE_PX
    setFades((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
  }, [])

  useEffect(() => {
    if (!open) {
      return
    }
    const el = scrollRef.current
    const raf = requestAnimationFrame(updateFades)
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf)
    }
    const observer = new ResizeObserver(updateFades)
    observer.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
    }
  }, [open, depsKey, updateFades])

  return { scrollRef, fades, updateFades }
}

export function ReleaseNotesDialog({
  open,
  baseVersion,
  previousVersion,
  releases,
  activeRelease,
  policy,
  onSelectBatch,
  onPolicyChange,
  onDismiss
}: {
  open: boolean
  baseVersion: string
  previousVersion: string | null
  releases: readonly StructuredReleaseNotes[]
  activeRelease: StructuredReleaseNotes
  policy: ChangelogDisplayPolicy
  onSelectBatch: (id: string) => void
  onPolicyChange: (next: ChangelogDisplayPolicy) => void
  onDismiss: () => void
}): JSX.Element {
  const t = useTranslate()
  const { scrollRef, fades, updateFades } = useScrollEdgeFades(open, activeRelease.id)

  const handleTabSelect = useCallback(
    (id: string): void => {
      onSelectBatch(id)
      const el = scrollRef.current
      if (el) {
        el.scrollTop = 0
        requestAnimationFrame(updateFades)
      }
    },
    [onSelectBatch, scrollRef, updateFades]
  )

  const eyebrowParts: string[] = []
  if (previousVersion && activeRelease.version === baseVersion) {
    eyebrowParts.push(
      t('updates.startupChangelog.updatedFrom', 'Updated from v{{from}}', {
        from: previousVersion
      })
    )
  }
  if (activeRelease.date) {
    eyebrowParts.push(activeRelease.date)
  }
  const eyebrowText =
    eyebrowParts.join(' · ') ||
    t('updates.startupChangelog.aboutSubtitle', 'Recent improvements and fixes in Tavro')

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onDismiss()
        }
      }}
    >
      <DialogContent
        surface="opaque-panel"
        showCloseButton={false}
        data-startup-changelog-dialog=""
        data-startup-changelog-policy-current={policy}
        className="w-[min(640px,calc(100vw-2rem))] sm:max-w-[640px] overflow-hidden"
      >
        <div className="tavro-rn-shell">
          <div className="tavro-rn-header">
            <div className="tavro-rn-title-wrap">
              <DialogTitle>
                {t('updates.startupChangelog.dialogTitle', "What's new in v{{version}}", {
                  version: activeRelease.version
                })}
              </DialogTitle>
              <DialogDescription data-startup-changelog-date="">{eyebrowText}</DialogDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onDismiss}
              aria-label={t('updates.startupChangelog.close', 'Close')}
              data-startup-changelog-close=""
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>

          {releases.length > 1 ? (
            <div className="tavro-rn-seg-wrap" data-release-notes-version-tabs="">
              <div
                role="tablist"
                aria-label={t('updates.startupChangelog.versionTabsLabel', 'Release versions')}
                className="tavro-rn-seg"
              >
                {releases.map((item) => {
                  const isActive = item.id === activeRelease.id
                  const label =
                    item.source === 'remote'
                      ? `${t('updates.startupChangelog.remoteBadge', 'Latest release')} · v${item.version}`
                      : `v${item.version}`
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-active={isActive ? 'true' : undefined}
                      data-release-notes-version-tab={item.id}
                      onClick={() => handleTabSelect(item.id)}
                      className="tavro-rn-seg-btn"
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          <div
            className="tavro-rn-body"
            data-fade-top={fades.top ? 'true' : 'false'}
            data-fade-bottom={fades.bottom ? 'true' : 'false'}
          >
            <div ref={scrollRef} onScroll={updateFades} className="tavro-rn-scroll scrollbar-sleek">
              <ReleaseNotesSectionList release={activeRelease} />
            </div>
          </div>

          <div className="tavro-rn-footer">
            <div className="tavro-rn-footer-meta">
              <div
                role="group"
                aria-label={t('updates.startupChangelog.policyLabel', 'Show on launch')}
                data-startup-changelog-policy=""
                className="tavro-rn-policy-group"
              >
                {POLICY_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={policy === option}
                    data-startup-changelog-policy-option={option}
                    onClick={() => onPolicyChange(option)}
                    className="tavro-rn-policy-btn"
                  >
                    {changelogPolicyLabel(option, t)}
                  </button>
                ))}
              </div>
              {activeRelease.releaseNotesUrl ? (
                <a
                  href={activeRelease.releaseNotesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={openAppHttpLinkFromAnchor}
                  className="tavro-rn-ext-link"
                >
                  <span>{t('updates.startupChangelog.fullReleaseNotes', 'Release notes')}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              ) : null}
            </div>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={onDismiss}
              data-startup-changelog-dismiss=""
            >
              {t('updates.startupChangelog.gotIt', 'Got it')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

import { useCallback, useEffect, useState, type JSX } from 'react'
import { ExternalLink, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { DEFAULT_LOCAL_CHANGELOG_VERSION } from '@/data/local-changelog'
import type { ChangelogRelease } from '../../../../../shared/updater/update-status-types'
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
import {
  baseVersionOf,
  buildStartupChangelogBatches,
  isLocalBuildVersion,
  localBuildBadge,
  type StartupChangelogBatch
} from './startup-changelog-model'
import {
  readChangelogDisplayPolicy,
  shouldAutoPresentStartupChangelog,
  writeChangelogDisplayPolicy,
  type ChangelogDisplayPolicy
} from './startup-changelog-policy'
import {
  closeStartupChangelogCard,
  hasAutoPresentedStartupChangelogThisSession,
  markAutoPresentedStartupChangelogThisSession,
  openStartupChangelogCard,
  useStartupChangelogCardOpen
} from './startup-changelog-store'

const ENTRY_DOT_TONES = ['bg-sky-500', 'bg-violet-500', 'bg-emerald-500'] as const

const POLICY_OPTIONS: readonly {
  value: ChangelogDisplayPolicy
  labelKey: string
  label: string
}[] = [
  { value: 'always', labelKey: 'updates.startupChangelog.policyAlways', label: '每次显示' },
  { value: 'on-update', labelKey: 'updates.startupChangelog.policyOnUpdate', label: '仅更新时' },
  { value: 'off', labelKey: 'updates.startupChangelog.policyOff', label: '关闭自动' }
]

function pendingToRelease(
  pending: ReturnType<typeof readPendingPostUpdateNotes>
): ChangelogRelease | null {
  if (!pending?.description?.trim()) {
    return null
  }
  return {
    title: pending.title?.trim() || `Tavro v${baseVersionOf(pending.version)}`,
    description: pending.description.trim(),
    releaseNotesUrl:
      pending.releaseNotesUrl?.trim() || getReleaseNotesUrlForVersion(pending.version)
  }
}

async function resolveAppVersion(): Promise<string> {
  try {
    const raw = await Promise.resolve(window.api?.updater?.getVersion?.())
    if (typeof raw === 'string' && raw.trim()) {
      const normalized = normalizeTagToVersion(raw).trim()
      if (normalized && normalized !== 'web') {
        return normalized
      }
    }
  } catch {
    // Fall back to the built-in changelog version.
  }
  return DEFAULT_LOCAL_CHANGELOG_VERSION
}

/** Bottom-left anchored, non-blocking what's-new card; opens on cold start per saved policy and from Update Center. */
export function StartupChangelogCard(): JSX.Element | null {
  const t = useTranslate()
  const open = useStartupChangelogCardOpen()
  const [version, setVersion] = useState<string>(DEFAULT_LOCAL_CHANGELOG_VERSION)
  const [remoteRelease, setRemoteRelease] = useState<ChangelogRelease | null>(null)
  const [policy, setPolicy] = useState<ChangelogDisplayPolicy>(() => readChangelogDisplayPolicy())

  useEffect(() => {
    let active = true
    void resolveAppVersion().then((resolvedVersion) => {
      if (!active) {
        return
      }
      setVersion(resolvedVersion)
      const pending = readPendingPostUpdateNotes()
      const pendingMatchesCurrent =
        pending !== null && normalizeTagToVersion(pending.version) === resolvedVersion
      const policyNow = readChangelogDisplayPolicy()
      const lastSeen = readLastSeenAppVersion()

      if (!hasAutoPresentedStartupChangelogThisSession()) {
        const shouldAutoPresent = shouldAutoPresentStartupChangelog({
          policy: policyNow,
          currentVersion: resolvedVersion,
          lastSeenVersion: lastSeen,
          hasPendingNotes: pendingMatchesCurrent
        })
        markAutoPresentedStartupChangelogThisSession()
        if (shouldAutoPresent) {
          openStartupChangelogCard()
        } else if (policyNow === 'on-update' && !lastSeen) {
          writeLastSeenAppVersion(resolvedVersion)
        }
      }

      if (pendingMatchesCurrent) {
        const pendingRelease = pendingToRelease(pending)
        if (pendingRelease) {
          setRemoteRelease(pendingRelease)
          return
        }
      }

      const releaseTarget = baseVersionOf(resolvedVersion)
      void Promise.resolve(window.api?.updater?.getReleaseNotes?.(releaseTarget))
        .then((release) => {
          if (!active) {
            return
          }
          if (release && typeof release.description === 'string' && release.description.trim()) {
            setRemoteRelease({
              title: release.title?.trim() || `Tavro v${releaseTarget}`,
              description: release.description.trim(),
              releaseNotesUrl:
                release.releaseNotesUrl?.trim() || getReleaseNotesUrlForVersion(releaseTarget)
            })
          }
        })
        .catch(() => {
          // Offline or local build: the built-in changelog remains visible.
        })
    })
    return () => {
      active = false
    }
  }, [])

  const handleClose = useCallback((): void => {
    writeLastSeenAppVersion(version)
    clearPendingPostUpdateNotes()
    closeStartupChangelogCard()
  }, [version])

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        handleClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, handleClose])

  if (!open) {
    return null
  }

  const handlePolicyChange = (next: ChangelogDisplayPolicy): void => {
    writeChangelogDisplayPolicy(next)
    setPolicy(next)
  }

  const batches: readonly StartupChangelogBatch[] = buildStartupChangelogBatches({
    currentVersion: version,
    remoteRelease
  })
  const baseVersion = baseVersionOf(version)
  const localBadge = isLocalBuildVersion(version) ? localBuildBadge(version) : null

  return (
    <div
      role="region"
      aria-label={t('updates.startupChangelog.title', '更新日志')}
      data-startup-changelog-card=""
      data-startup-changelog-policy-current={policy}
      className="fixed bottom-4 left-4 z-[60] flex w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-floating outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 motion-safe:ease-out"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border/70 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-primary text-primary-foreground shadow-xs"
          >
            <svg width="17" height="17" viewBox="0 0 64 64" fill="none">
              <path fill="currentColor" d="M12 14h40l-4 12H38v26H26V26H12V14Z" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold tracking-tight text-foreground">
                {t('updates.startupChangelog.title', '更新日志')}
              </h2>
              <span className="shrink-0 rounded-full border border-border/80 bg-muted px-2 py-0.5 font-mono text-3xs font-medium leading-none text-muted-foreground">
                v{baseVersion}
              </span>
              {localBadge ? (
                <span
                  data-startup-changelog-build=""
                  className="shrink-0 rounded-full border border-border/80 bg-muted px-2 py-0.5 font-mono text-3xs font-medium leading-none text-muted-foreground"
                >
                  {localBadge}
                </span>
              ) : null}
            </div>
            <p className="mt-1 truncate text-2xs text-muted-foreground">
              {t(
                'updates.startupChangelog.subtitle',
                '近期更新与修复记录，可随时在更新中心重新打开'
              )}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={handleClose}
          aria-label={t('updates.startupChangelog.close', '关闭')}
          data-startup-changelog-close=""
          className="-mr-1 shrink-0"
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>

      <div className="scrollbar-sleek max-h-[min(60vh,26rem)] space-y-4 overflow-y-auto px-4 py-3.5">
        {batches.map((batch, batchIndex) => (
          <section
            key={batch.id}
            data-changelog-batch={batch.id}
            data-changelog-source={batch.source}
            aria-label={batch.title}
            className={cn(batchIndex > 0 && 'border-t border-border/60 pt-3.5')}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-muted px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide text-muted-foreground">
                {batch.source === 'remote'
                  ? t('updates.startupChangelog.remoteBadge', '最新发布')
                  : batch.wave}
              </span>
              {batch.date ? (
                <span className="text-3xs tabular-nums text-muted-foreground">{batch.date}</span>
              ) : null}
              {batch.source === 'remote' && batch.releaseNotesUrl ? (
                <a
                  href={batch.releaseNotesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={openAppHttpLinkFromAnchor}
                  className="inline-flex items-center gap-0.5 text-3xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span>{t('updates.postUpdate.viewReleaseNotesShort', '发布说明')}</span>
                  <ExternalLink className="size-2.5" aria-hidden />
                </a>
              ) : null}
            </div>
            <h3 className="mt-1.5 text-[13px] font-semibold leading-snug text-foreground">
              {batch.title}
            </h3>
            {batch.summary ? (
              <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                {batch.summary}
              </p>
            ) : null}
            <ul className="mt-1.5 divide-y divide-border/50">
              {batch.entries.map((entry, index) => (
                <li
                  key={`${batch.id}:${index}:${entry.lead ?? entry.text.slice(0, 20)}`}
                  className="flex items-start gap-2.5 py-2 text-xs leading-relaxed"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'mt-1.5 size-1.5 shrink-0 rounded-full',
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
          </section>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-muted/30 px-4 py-2.5">
        <div
          role="group"
          aria-label={t('updates.startupChangelog.policyLabel', '启动时显示')}
          data-startup-changelog-policy=""
          className="flex items-center gap-0.5 rounded-lg bg-muted/70 p-0.5"
        >
          {POLICY_OPTIONS.map((option) => {
            const active = policy === option.value
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                data-startup-changelog-policy-option={option.value}
                onClick={() => handlePolicyChange(option.value)}
                className={cn(
                  'cursor-pointer rounded-md px-2 py-1 text-2xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t(option.labelKey, option.label)}
              </button>
            )
          })}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleClose}
          data-startup-changelog-dismiss=""
          className="shrink-0"
        >
          {t('updates.startupChangelog.dismiss', '关闭')}
        </Button>
      </div>
    </div>
  )
}

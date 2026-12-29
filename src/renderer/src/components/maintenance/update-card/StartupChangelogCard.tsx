import { useCallback, useEffect, useState, type JSX } from 'react'
import { ExternalLink, Sparkles, Wrench, X } from 'lucide-react'
import tavroBrandIcon from '@/assets/tavro-brand-icon.png'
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
  type StartupChangelogBatch,
  type StartupChangelogGroup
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

const POLICY_OPTIONS: readonly ChangelogDisplayPolicy[] = ['on-update', 'always', 'off']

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

const GROUP_TONES = {
  features: {
    pill: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    icon: Sparkles
  },
  fixes: {
    pill: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    icon: Wrench
  }
} as const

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

function ChangelogGroupHeading({
  group,
  t
}: {
  group: StartupChangelogGroup
  t: ReturnType<typeof useTranslate>
}): JSX.Element {
  if (group.kind === 'release') {
    return (
      <span className="rounded-full bg-muted px-2 py-0.5 text-3xs font-semibold text-muted-foreground">
        {t('updates.startupChangelog.remoteBadge', 'Latest release')}
      </span>
    )
  }
  const tone = GROUP_TONES[group.kind]
  const Icon = tone.icon
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-3xs font-semibold leading-none',
        tone.pill
      )}
    >
      <Icon className="size-3" aria-hidden />
      {group.title}
    </span>
  )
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
  const updateDate = batches.find((batch) => batch.date)?.date ?? ''

  return (
    <div
      role="region"
      aria-label={t('updates.startupChangelog.title', 'Changelog')}
      data-startup-changelog-card=""
      data-startup-changelog-policy-current={policy}
      className="fixed bottom-4 left-4 z-[60] flex w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-floating outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 motion-safe:ease-out"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src={tavroBrandIcon}
            alt=""
            aria-hidden="true"
            data-startup-changelog-logo=""
            className="size-8 shrink-0 rounded-lg object-contain shadow-xs"
          />
          <h2 className="truncate text-sm font-semibold tracking-tight text-foreground">
            {t('updates.startupChangelog.title', 'Changelog')}
          </h2>
          <span className="shrink-0 rounded-full border border-border/70 bg-muted px-2 py-0.5 font-mono text-3xs font-medium leading-none text-muted-foreground">
            v{baseVersion}
          </span>
          {updateDate ? (
            <span
              data-startup-changelog-date=""
              className="shrink-0 text-3xs tabular-nums text-muted-foreground"
            >
              {updateDate}
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={handleClose}
          aria-label={t('updates.startupChangelog.close', 'Close')}
          data-startup-changelog-close=""
          className="-mr-1 shrink-0"
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>

      <div className="scrollbar-sleek max-h-[min(60vh,26rem)] space-y-4 overflow-y-auto px-4 py-3">
        {batches.map((batch, batchIndex) => (
          <section
            key={batch.id}
            data-changelog-batch={batch.id}
            data-changelog-source={batch.source}
            aria-label={batch.title}
            className={cn(batchIndex > 0 && 'border-t border-border/50 pt-3.5')}
          >
            {batch.source === 'remote' ? (
              <h3 className="mb-1.5 text-[13px] font-semibold leading-snug text-foreground">
                {batch.title}
              </h3>
            ) : null}
            {batch.groups.map((group, groupIndex) => (
              <div
                key={group.kind}
                data-changelog-group={group.kind}
                className={cn(groupIndex > 0 && 'mt-3 border-t border-border/50 pt-3')}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <ChangelogGroupHeading group={group} t={t} />
                  {group.kind === 'release' && batch.releaseNotesUrl ? (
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
                <ul className="divide-y divide-border/40">
                  {group.entries.map((entry, index) => (
                    <li
                      key={`${batch.id}:${group.kind}:${index}:${entry.lead ?? entry.text.slice(0, 20)}`}
                      data-changelog-entry=""
                      className="py-1.5 text-xs leading-relaxed"
                    >
                      <div className="min-w-0 break-words">
                        {entry.lead ? (
                          <>
                            <strong className="font-semibold text-foreground">{entry.lead}</strong>
                            <span className="text-muted-foreground"> — {entry.text}</span>
                          </>
                        ) : (
                          <span className="text-foreground/90">{entry.text}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/30 px-4 py-2.5">
        <div
          role="group"
          aria-label={t('updates.startupChangelog.policyLabel', 'Show on launch')}
          data-startup-changelog-policy=""
          className="flex items-center gap-0.5 rounded-lg bg-muted/70 p-0.5"
        >
          {POLICY_OPTIONS.map((option) => {
            const active = policy === option
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                data-startup-changelog-policy-option={option}
                onClick={() => handlePolicyChange(option)}
                className={cn(
                  'cursor-pointer rounded-md px-2 py-1 text-2xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {changelogPolicyLabel(option, t)}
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
          {t('updates.startupChangelog.dismiss', 'Close')}
        </Button>
      </div>
    </div>
  )
}

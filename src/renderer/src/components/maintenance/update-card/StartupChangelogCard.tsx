import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import { DEFAULT_LOCAL_CHANGELOG_VERSION } from '@/data/local-changelog'
import {
  getReleaseNotesUrlForVersion,
  normalizeTagToVersion
} from '../../../../../shared/updater/release-channel'
import type { ChangelogRelease } from '../../../../../shared/updater/update-status-types'
import {
  clearPendingPostUpdateNotes,
  readLastSeenAppVersion,
  readPendingPostUpdateNotes,
  writeLastSeenAppVersion
} from './post-update-changelog-storage'
import { PostUpdateNoticePill } from './PostUpdateNoticePill'
import { ReleaseNotesDialog } from './ReleaseNotesDialog'
import { buildStructuredReleaseNotes } from './release-notes-structured'
import { baseVersionOf, buildStartupChangelogBatches } from './startup-changelog-model'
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
  openStartupChangelogNotice,
  useStartupChangelogCardOpen,
  useStartupChangelogNoticeOpen
} from './startup-changelog-store'

const MAX_VERSION_TABS = 8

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

/**
 * Quiet Kettu-style release notes flow:
 * - Auto-presents as a slim, non-blocking bottom-right pill after updates.
 * - Opens a centered, editorial wide dialog when clicked or triggered from Settings / Menu.
 */
export function StartupChangelogCard(): JSX.Element | null {
  const dialogOpen = useStartupChangelogCardOpen()
  const noticeOpen = useStartupChangelogNoticeOpen()
  const [version, setVersion] = useState<string>(DEFAULT_LOCAL_CHANGELOG_VERSION)
  const [previousVersion, setPreviousVersion] = useState<string | null>(null)
  const [remoteRelease, setRemoteRelease] = useState<ChangelogRelease | null>(null)
  const [policy, setPolicy] = useState<ChangelogDisplayPolicy>(() => readChangelogDisplayPolicy())
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null)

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
      const prevBase = lastSeen ? baseVersionOf(lastSeen) : null
      const currBase = baseVersionOf(resolvedVersion)
      setPreviousVersion(prevBase && prevBase !== currBase ? prevBase : null)

      if (!hasAutoPresentedStartupChangelogThisSession()) {
        const shouldAutoPresent = shouldAutoPresentStartupChangelog({
          policy: policyNow,
          currentVersion: resolvedVersion,
          lastSeenVersion: lastSeen,
          hasPendingNotes: pendingMatchesCurrent
        })
        markAutoPresentedStartupChangelogThisSession()
        if (shouldAutoPresent) {
          openStartupChangelogNotice()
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
          // Offline or local build: built-in release history remains available.
        })
    })
    return () => {
      active = false
    }
  }, [])

  const releases = useMemo(() => {
    const rawBatches = buildStartupChangelogBatches({ currentVersion: version, remoteRelease })
    return rawBatches.slice(0, MAX_VERSION_TABS).map(buildStructuredReleaseNotes)
  }, [version, remoteRelease])

  const activeRelease = useMemo(
    () => releases.find((item) => item.id === selectedBatchId) ?? releases[0] ?? null,
    [releases, selectedBatchId]
  )

  const handleDismiss = useCallback((): void => {
    writeLastSeenAppVersion(version)
    clearPendingPostUpdateNotes()
    closeStartupChangelogCard()
  }, [version])

  const handlePolicyChange = useCallback((next: ChangelogDisplayPolicy): void => {
    writeChangelogDisplayPolicy(next)
    setPolicy(next)
  }, [])

  const baseVersion = baseVersionOf(version)

  if (noticeOpen && !dialogOpen) {
    return (
      <PostUpdateNoticePill
        version={baseVersion}
        onOpenNotes={() => openStartupChangelogCard()}
        onDismiss={handleDismiss}
      />
    )
  }

  if (!dialogOpen || !activeRelease) {
    return null
  }

  return (
    <ReleaseNotesDialog
      open={dialogOpen}
      baseVersion={baseVersion}
      previousVersion={previousVersion}
      releases={releases}
      activeRelease={activeRelease}
      policy={policy}
      onSelectBatch={setSelectedBatchId}
      onPolicyChange={handlePolicyChange}
      onDismiss={handleDismiss}
    />
  )
}

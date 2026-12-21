import { compareAppVersions } from '../../../../../shared/app-lifecycle/identity/app-version'
import { normalizeTagToVersion } from '../../../../../shared/updater/release-channel'
import { baseVersionOf, isLocalBuildVersion } from './startup-changelog-model'

export type ChangelogDisplayPolicy = 'always' | 'on-update' | 'off'

export const DEFAULT_CHANGELOG_DISPLAY_POLICY: ChangelogDisplayPolicy = 'on-update'

export const CHANGELOG_POLICY_STORAGE_KEY = 'tavro.startupChangelogPresentation.v1'

export function readChangelogDisplayPolicy(): ChangelogDisplayPolicy {
  try {
    const raw = window.localStorage.getItem(CHANGELOG_POLICY_STORAGE_KEY)
    if (raw === 'always' || raw === 'on-update' || raw === 'off') {
      return raw
    }
  } catch {
    // Ignore storage errors.
  }
  return DEFAULT_CHANGELOG_DISPLAY_POLICY
}

export function writeChangelogDisplayPolicy(policy: ChangelogDisplayPolicy): void {
  try {
    window.localStorage.setItem(CHANGELOG_POLICY_STORAGE_KEY, policy)
  } catch {
    // Ignore storage errors.
  }
}

function isNewerThanSeen(currentVersion: string, lastSeenVersion: string): boolean {
  if (!isLocalBuildVersion(currentVersion)) {
    return compareAppVersions(currentVersion, lastSeenVersion) > 0
  }
  const baseComparison = compareAppVersions(
    baseVersionOf(currentVersion),
    baseVersionOf(lastSeenVersion)
  )
  if (baseComparison !== 0) {
    return baseComparison > 0
  }
  return currentVersion !== lastSeenVersion.trim()
}

export function shouldAutoPresentStartupChangelog(input: {
  policy: ChangelogDisplayPolicy
  currentVersion: string | null | undefined
  lastSeenVersion: string | null
  hasPendingNotes: boolean
}): boolean {
  if (input.policy === 'off') {
    return false
  }
  const currentVersion = normalizeTagToVersion(input.currentVersion ?? '').trim()
  if (!currentVersion || currentVersion === 'web') {
    return false
  }
  if (input.policy === 'always') {
    return true
  }
  if (input.hasPendingNotes) {
    return true
  }
  if (!input.lastSeenVersion) {
    return true
  }
  return isNewerThanSeen(currentVersion, input.lastSeenVersion)
}

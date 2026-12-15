import type { UpdateStatus } from '../../../shared/updater/update-status-types'
import { rustClassifyUpdateFailure } from '../rust-updater-manifest-client'
import {
  rustCompareVersions,
  rustIsPrereleaseVersion,
  rustIsValidVersion
} from '../rust-updater-policy-client'

export function compareVersions(left: string, right: string): number {
  return rustCompareVersions(left, right)
}
export function isPrereleaseVersion(version: string): boolean {
  return rustIsPrereleaseVersion(version)
}
export function isValidVersion(version: string): boolean {
  return rustIsValidVersion(version)
}

export function statusesEqual(left: UpdateStatus, right: UpdateStatus): boolean {
  if (
    left.source !== right.source ||
    left.automaticDownload !== right.automaticDownload ||
    left.installOnQuit !== right.installOnQuit ||
    left.requiredByTeam !== right.requiredByTeam ||
    left.requiredByTavro !== right.requiredByTavro
  ) {
    return false
  }
  switch (left.state) {
    case 'idle':
      return right.state === 'idle'
    case 'checking':
      return right.state === 'checking' && left.userInitiated === right.userInitiated
    case 'not-available':
      return (
        right.state === 'not-available' &&
        left.userInitiated === right.userInitiated &&
        left.delayedUpdate?.version === right.delayedUpdate?.version &&
        left.delayedUpdate?.availableAt === right.delayedUpdate?.availableAt &&
        left.delayedUpdate?.releasedAt === right.delayedUpdate?.releasedAt &&
        left.delayedUpdate?.delayDays === right.delayedUpdate?.delayDays &&
        left.unsupportedSystemUpdate?.version === right.unsupportedSystemUpdate?.version &&
        left.unsupportedSystemUpdate?.minimumMacosVersion ===
          right.unsupportedSystemUpdate?.minimumMacosVersion
      )
    case 'available':
      return (
        right.state === 'available' &&
        left.version === right.version &&
        left.activeNudgeId === right.activeNudgeId &&
        left.releaseUrl === right.releaseUrl &&
        // Changelog objects are recreated per check; dedupe by presence rather than reference.
        Boolean(left.changelog) === Boolean(right.changelog)
      )
    case 'downloading':
      return (
        right.state === 'downloading' &&
        left.version === right.version &&
        left.activeNudgeId === right.activeNudgeId &&
        left.percent === right.percent
      )
    case 'downloaded':
      return (
        right.state === 'downloaded' &&
        left.version === right.version &&
        left.activeNudgeId === right.activeNudgeId &&
        left.releaseUrl === right.releaseUrl &&
        left.teamRestart?.phase === right.teamRestart?.phase &&
        left.teamRestart?.deadlineAt === right.teamRestart?.deadlineAt &&
        (left.teamRestart?.phase !== 'countdown' ||
          (right.teamRestart?.phase === 'countdown' &&
            left.teamRestart.countdownEndsAt === right.teamRestart.countdownEndsAt))
      )
    case 'error':
      return (
        right.state === 'error' &&
        left.message === right.message &&
        left.failurePhase === right.failurePhase &&
        left.version === right.version &&
        left.retryable === right.retryable &&
        left.retryAction === right.retryAction &&
        left.userInitiated === right.userInitiated &&
        left.activeNudgeId === right.activeNudgeId &&
        // Recovery identity fences async actions, so same-valued recaptures must reach the renderer.
        left.recovery === right.recovery
      )
  }
}

export function isGitHubReleaseTransitionFailure(normalizedMessage: string): boolean {
  return rustClassifyUpdateFailure(normalizedMessage).releaseTransition
}

export function isMissingUpdateManifestFailure(message: string): boolean {
  return rustClassifyUpdateFailure(message).missingManifest
}

export function isReleaseAssetsPublishingFailure(message: string): boolean {
  return rustClassifyUpdateFailure(message).assetsPublishing
}

export function isBenignCheckFailure(message: string): boolean {
  return rustClassifyUpdateFailure(message).benign
}

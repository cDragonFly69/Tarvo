import { isDeepStrictEqual } from 'node:util'
import type { TavroCloudTeamPolicy } from '../../../shared/tavro-profiles/tavro-cloud-team-policy'
import type { UpdateCheckVariant } from '../lifecycle/updater-types'
import type { ReleaseChannel } from '../../../shared/updater/release-channel'
import {
  rustApplyEmergencyUpdateFloor,
  rustReleaseSelectionPolicy,
  rustRequiredMinimumVersion,
  rustRequiresTeamRelease,
  rustTeamAllowsUpdate
} from '../rust-updater-policy-client'

export type TeamUpdatePolicy = Pick<
  TavroCloudTeamPolicy,
  | 'updateChannel'
  | 'updateDelayDays'
  | 'minimumVersion'
  | 'forceUpdates'
  | 'forceUpdateDelayDays'
  | 'forceUsesMemberDelay'
  | 'restartDeadlineHours'
> & {
  orgIds: readonly string[]
  emergency?: true
}

export type TeamUpdateApproval = {
  policy: TeamUpdatePolicy | undefined
  tags: readonly string[]
}

export function managesUpdates(policy: TeamUpdatePolicy | undefined): boolean {
  return (
    policy?.updateChannel !== undefined ||
    policy?.updateDelayDays !== undefined ||
    policy?.minimumVersion !== undefined ||
    policy?.forceUpdates === true
  )
}

export function sameTeamUpdatePolicy(
  left: TeamUpdatePolicy | undefined,
  right: TeamUpdatePolicy | undefined
): boolean {
  return (
    isDeepStrictEqual(left?.orgIds, right?.orgIds) &&
    left?.updateChannel === right?.updateChannel &&
    left?.updateDelayDays === right?.updateDelayDays &&
    left?.minimumVersion === right?.minimumVersion &&
    left?.forceUpdates === right?.forceUpdates &&
    left?.forceUpdateDelayDays === right?.forceUpdateDelayDays &&
    left?.forceUsesMemberDelay === right?.forceUsesMemberDelay &&
    left?.restartDeadlineHours === right?.restartDeadlineHours &&
    left?.emergency === right?.emergency
  )
}

export function applyEmergencyUpdateFloor(
  team: TeamUpdatePolicy | undefined,
  minimum: string | null,
  currentVersion: string
): TeamUpdatePolicy | undefined {
  const result = rustApplyEmergencyUpdateFloor(team, minimum, currentVersion)
  return team && result && isDeepStrictEqual(result, team) ? team : result
}

export function requiredMinimumVersion(
  policy: TeamUpdatePolicy | undefined,
  currentVersion: string
): string | undefined {
  return rustRequiredMinimumVersion(policy, currentVersion)
}

export function requiresTeamRelease(
  policy: TeamUpdatePolicy | undefined,
  currentVersion: string,
  version: string
): boolean {
  return rustRequiresTeamRelease(policy, currentVersion, version)
}

export function teamAllowsUpdate(
  policy: TeamUpdatePolicy | undefined,
  approval: TeamUpdateApproval | null,
  version: string,
  routineRelease: boolean
): boolean {
  return rustTeamAllowsUpdate(policy, approval, version, routineRelease)
}

export function releaseSelectionPolicy({
  team,
  variant,
  version,
  includePrerelease,
  memberChannel,
  ignoreDelay,
  getUpdateDelayDays
}: {
  team: TeamUpdatePolicy | undefined
  variant: UpdateCheckVariant
  version: string
  includePrerelease: boolean
  memberChannel?: ReleaseChannel | null
  ignoreDelay: boolean
  getUpdateDelayDays: (() => number) | null
}): {
  isPerfCheck: boolean
  includePrerelease: boolean
  delayDays: number
  minimumVersion?: string
} {
  let memberDelayDays = 0
  try {
    memberDelayDays = getUpdateDelayDays?.() ?? 0
  } catch {
    // A settings read failure must not block updates entirely.
  }
  return rustReleaseSelectionPolicy({
    team,
    variant,
    version,
    includePrerelease,
    memberChannel,
    ignoreDelay,
    memberDelayDays
  })
}

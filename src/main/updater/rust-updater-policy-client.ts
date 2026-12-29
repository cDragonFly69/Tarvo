import { callRustInprocess } from '../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../shared/errors/error-message'
import type { ReleaseChannel } from '../../shared/updater/release-channel'
import type { UpdateCheckVariant } from './lifecycle/updater-types'
import type { TeamUpdateApproval, TeamUpdatePolicy } from './releases/updater-release-policy'
import type {
  RustParsedUpdateManifest,
  RustUpdateCheckAction
} from './rust-updater-manifest-client'

export class UpdaterPolicyRustUnavailableError extends Error {
  readonly code = 'UPDATER_POLICY_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-updater-policy failed: ${detail}`)
    this.name = 'UpdaterPolicyRustUnavailableError'
  }
}

export type RustDatedReleaseTag = {
  tag: string
  version: string
  releasedAt: number | null
}

type UpdaterPolicyResponse = {
  ok: boolean
  error?: string
  comparison?: number
  valid?: boolean
  prerelease?: boolean
  channel?: ReleaseChannel
  manifestName?: string
  supported?: boolean
  dedicatedRepo?: boolean
  repo?: string
  requiresManualInstall?: boolean
  policy?: TeamUpdatePolicy
  minimumVersion?: string
  allowed?: boolean
  selection?: {
    isPerfCheck: boolean
    includePrerelease: boolean
    delayDays: number
    minimumVersion?: string
  }
  releaseDelay?: {
    eligible: RustDatedReleaseTag[]
    heldRelease: RustDatedReleaseTag | null
    eligibleTags: string[]
  }
  oldEnough?: boolean
  missingManifest?: boolean
  releaseTransition?: boolean
  assetsPublishing?: boolean
  benign?: boolean
  manifest?: RustParsedUpdateManifest
  expectedSha512?: string
  verified?: boolean
  action?: RustUpdateCheckAction
}

export function invokeUpdaterPolicySync(payload: Record<string, unknown>): UpdaterPolicyResponse {
  let parsed: UpdaterPolicyResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-updater-policy emits UpdaterPolicyResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-updater-policy', `${JSON.stringify(payload)}\n`)
    ) as UpdaterPolicyResponse
  } catch (error) {
    throw new UpdaterPolicyRustUnavailableError(errorMessage(error))
  }

  if (!parsed.ok) {
    throw new UpdaterPolicyRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustCompareVersions(left: string, right: string): number {
  const res = invokeUpdaterPolicySync({ op: 'compare_versions', left, right })
  if (typeof res.comparison !== 'number') {
    throw new UpdaterPolicyRustUnavailableError('missing comparison in response')
  }
  return res.comparison
}

export function rustIsValidVersion(version: string): boolean {
  const res = invokeUpdaterPolicySync({ op: 'is_valid_version', version })
  if (typeof res.valid !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing valid in response')
  }
  return res.valid
}

export function rustIsPrereleaseVersion(version: string): boolean {
  const res = invokeUpdaterPolicySync({ op: 'is_prerelease_version', version })
  if (typeof res.prerelease !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing prerelease in response')
  }
  return res.prerelease
}

export function rustApplyEmergencyUpdateFloor(
  team: TeamUpdatePolicy | undefined,
  minimum: string | null,
  currentVersion: string
): TeamUpdatePolicy | undefined {
  const res = invokeUpdaterPolicySync({
    op: 'apply_emergency_floor',
    team: team ?? null,
    minimum,
    currentVersion
  })
  return res.policy
}

export function rustRequiredMinimumVersion(
  policy: TeamUpdatePolicy | undefined,
  currentVersion: string
): string | undefined {
  const res = invokeUpdaterPolicySync({
    op: 'required_minimum_version',
    policy: policy ?? null,
    currentVersion
  })
  return res.minimumVersion
}

export function rustRequiresTeamRelease(
  policy: TeamUpdatePolicy | undefined,
  currentVersion: string,
  version: string
): boolean {
  const res = invokeUpdaterPolicySync({
    op: 'requires_team_release',
    policy: policy ?? null,
    currentVersion,
    version
  })
  if (typeof res.allowed !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing allowed in response')
  }
  return res.allowed
}

export function rustTeamAllowsUpdate(
  policy: TeamUpdatePolicy | undefined,
  approval: TeamUpdateApproval | null,
  version: string,
  routineRelease: boolean
): boolean {
  const res = invokeUpdaterPolicySync({
    op: 'team_allows_update',
    policy: policy ?? null,
    approval,
    version,
    routineRelease
  })
  if (typeof res.allowed !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing allowed in response')
  }
  return res.allowed
}

export function rustReleaseSelectionPolicy(args: {
  team: TeamUpdatePolicy | undefined
  variant: UpdateCheckVariant
  version: string
  includePrerelease: boolean
  memberChannel?: ReleaseChannel | null
  ignoreDelay: boolean
  memberDelayDays: number
}): {
  isPerfCheck: boolean
  includePrerelease: boolean
  delayDays: number
  minimumVersion?: string
} {
  const res = invokeUpdaterPolicySync({
    op: 'release_selection_policy',
    team: args.team ?? null,
    variant: args.variant,
    version: args.version,
    includePrerelease: args.includePrerelease,
    memberChannel: args.memberChannel ?? null,
    ignoreDelay: args.ignoreDelay,
    memberDelayDays: args.memberDelayDays
  })
  if (!res.selection) {
    throw new UpdaterPolicyRustUnavailableError('missing selection in response')
  }
  return res.selection
}

export function rustApplyReleaseDelay(
  candidates: readonly RustDatedReleaseTag[],
  allTags: readonly RustDatedReleaseTag[],
  currentVersion: string,
  minReleaseAgeMs: number,
  now: number
): {
  eligible: RustDatedReleaseTag[]
  heldRelease: RustDatedReleaseTag | null
  eligibleTags: string[]
} {
  const res = invokeUpdaterPolicySync({
    op: 'apply_release_delay',
    candidates,
    allTags,
    currentVersion,
    minReleaseAgeMs,
    now
  })
  if (!res.releaseDelay) {
    throw new UpdaterPolicyRustUnavailableError('missing releaseDelay in response')
  }
  return res.releaseDelay
}

export function rustIsReleaseOldEnough(entry: RustDatedReleaseTag, cutoff: number): boolean {
  const res = invokeUpdaterPolicySync({ op: 'is_release_old_enough', entry, cutoff })
  if (typeof res.oldEnough !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing oldEnough in response')
  }
  return res.oldEnough
}

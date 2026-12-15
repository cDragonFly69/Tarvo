import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import type { ReleaseChannel } from '../../shared/updater/release-channel'
import type { UpdateCheckVariant } from './lifecycle/updater-types'
import type { TeamUpdateApproval, TeamUpdatePolicy } from './releases/updater-release-policy'
import type {
  RustParsedUpdateManifest,
  RustUpdateCheckAction
} from './rust-updater-manifest-client'

const UPDATER_POLICY_BRIDGE_TIMEOUT_MS = 5_000
const UPDATER_POLICY_BRIDGE_MAX_OUTPUT_BYTES = 4 * 1024 * 1024

export class UpdaterPolicyRustUnavailableError extends Error {
  readonly code = 'UPDATER_POLICY_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-updater-policy is unavailable: ${detail}`)
    this.name = 'UpdaterPolicyRustUnavailableError'
  }
}

export function resolveUpdaterPolicyRustExecutable(executable?: string): string {
  if (executable) {
    return executable
  }
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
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

export function invokeUpdaterPolicySync(
  payload: Record<string, unknown>,
  executable?: string
): UpdaterPolicyResponse {
  const binaryPath = resolveUpdaterPolicyRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new UpdaterPolicyRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-updater-policy'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: UPDATER_POLICY_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: UPDATER_POLICY_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new UpdaterPolicyRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new UpdaterPolicyRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new UpdaterPolicyRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: UpdaterPolicyResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-updater-policy emits UpdaterPolicyResponse JSON.
    parsed = JSON.parse(stdout) as UpdaterPolicyResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new UpdaterPolicyRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new UpdaterPolicyRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustCompareVersions(left: string, right: string, executable?: string): number {
  const res = invokeUpdaterPolicySync({ op: 'compare_versions', left, right }, executable)
  if (typeof res.comparison !== 'number') {
    throw new UpdaterPolicyRustUnavailableError('missing comparison in response')
  }
  return res.comparison
}

export function rustIsValidVersion(version: string, executable?: string): boolean {
  const res = invokeUpdaterPolicySync({ op: 'is_valid_version', version }, executable)
  if (typeof res.valid !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing valid in response')
  }
  return res.valid
}

export function rustIsPrereleaseVersion(version: string, executable?: string): boolean {
  const res = invokeUpdaterPolicySync({ op: 'is_prerelease_version', version }, executable)
  if (typeof res.prerelease !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing prerelease in response')
  }
  return res.prerelease
}

export function rustApplyEmergencyUpdateFloor(
  team: TeamUpdatePolicy | undefined,
  minimum: string | null,
  currentVersion: string,
  executable?: string
): TeamUpdatePolicy | undefined {
  const res = invokeUpdaterPolicySync(
    { op: 'apply_emergency_floor', team: team ?? null, minimum, currentVersion },
    executable
  )
  return res.policy
}

export function rustRequiredMinimumVersion(
  policy: TeamUpdatePolicy | undefined,
  currentVersion: string,
  executable?: string
): string | undefined {
  const res = invokeUpdaterPolicySync(
    { op: 'required_minimum_version', policy: policy ?? null, currentVersion },
    executable
  )
  return res.minimumVersion
}

export function rustRequiresTeamRelease(
  policy: TeamUpdatePolicy | undefined,
  currentVersion: string,
  version: string,
  executable?: string
): boolean {
  const res = invokeUpdaterPolicySync(
    { op: 'requires_team_release', policy: policy ?? null, currentVersion, version },
    executable
  )
  if (typeof res.allowed !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing allowed in response')
  }
  return res.allowed
}

export function rustTeamAllowsUpdate(
  policy: TeamUpdatePolicy | undefined,
  approval: TeamUpdateApproval | null,
  version: string,
  routineRelease: boolean,
  executable?: string
): boolean {
  const res = invokeUpdaterPolicySync(
    {
      op: 'team_allows_update',
      policy: policy ?? null,
      approval,
      version,
      routineRelease
    },
    executable
  )
  if (typeof res.allowed !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing allowed in response')
  }
  return res.allowed
}

export function rustReleaseSelectionPolicy(
  args: {
    team: TeamUpdatePolicy | undefined
    variant: UpdateCheckVariant
    version: string
    includePrerelease: boolean
    memberChannel?: ReleaseChannel | null
    ignoreDelay: boolean
    memberDelayDays: number
  },
  executable?: string
): {
  isPerfCheck: boolean
  includePrerelease: boolean
  delayDays: number
  minimumVersion?: string
} {
  const res = invokeUpdaterPolicySync(
    {
      op: 'release_selection_policy',
      team: args.team ?? null,
      variant: args.variant,
      version: args.version,
      includePrerelease: args.includePrerelease,
      memberChannel: args.memberChannel ?? null,
      ignoreDelay: args.ignoreDelay,
      memberDelayDays: args.memberDelayDays
    },
    executable
  )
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
  now: number,
  executable?: string
): {
  eligible: RustDatedReleaseTag[]
  heldRelease: RustDatedReleaseTag | null
  eligibleTags: string[]
} {
  const res = invokeUpdaterPolicySync(
    {
      op: 'apply_release_delay',
      candidates,
      allTags,
      currentVersion,
      minReleaseAgeMs,
      now
    },
    executable
  )
  if (!res.releaseDelay) {
    throw new UpdaterPolicyRustUnavailableError('missing releaseDelay in response')
  }
  return res.releaseDelay
}

export function rustIsReleaseOldEnough(
  entry: RustDatedReleaseTag,
  cutoff: number,
  executable?: string
): boolean {
  const res = invokeUpdaterPolicySync({ op: 'is_release_old_enough', entry, cutoff }, executable)
  if (typeof res.oldEnough !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing oldEnough in response')
  }
  return res.oldEnough
}

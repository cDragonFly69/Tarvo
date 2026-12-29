import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import {
  isRustLinuxPackageUnavailableReason,
  validateRustInstallPreflightResult,
  type RustDownloadedArtifactVerification,
  type RustInstallPreflightInput,
  type RustInstallPreflightResult,
  type RustLinuxPackageUnavailableReason,
  type RustVerifyDownloadedArtifactInput,
  type UpdaterVerifyResponse
} from './updater-verify-contract'

export type * from './updater-verify-contract'

const UPDATER_VERIFY_BRIDGE_TIMEOUT_MS = 30_000
const UPDATER_VERIFY_BRIDGE_MAX_OUTPUT_BYTES = 4 * 1024 * 1024

export class UpdaterVerifyRustUnavailableError extends Error {
  readonly code = 'UPDATER_VERIFY_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-updater-verify is unavailable: ${detail}`)
    this.name = 'UpdaterVerifyRustUnavailableError'
  }
}

export function resolveUpdaterVerifyRustExecutable(executable?: string): string {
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

export async function invokeUpdaterVerify(
  payload: Record<string, unknown>,
  executable?: string,
  timeoutMs: number = UPDATER_VERIFY_BRIDGE_TIMEOUT_MS
): Promise<UpdaterVerifyResponse> {
  const binaryPath = resolveUpdaterVerifyRustExecutable(executable)

  let result
  try {
    result = await runProcess({
      program: binaryPath,
      args: ['desktop-updater-verify'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs,
      maxOutputBytes: UPDATER_VERIFY_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new UpdaterVerifyRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new UpdaterVerifyRustUnavailableError('process timed out')
  }

  if (result.outputTruncated) {
    throw new UpdaterVerifyRustUnavailableError('response exceeded the output limit')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new UpdaterVerifyRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: UpdaterVerifyResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-updater-verify emits UpdaterVerifyResponse JSON.
    parsed = JSON.parse(stdout) as UpdaterVerifyResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new UpdaterVerifyRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new UpdaterVerifyRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export async function rustVerifyDownloadedArtifact(
  input: RustVerifyDownloadedArtifactInput,
  executable?: string
): Promise<RustDownloadedArtifactVerification> {
  const res = await invokeUpdaterVerify(
    {
      op: 'verify_downloaded_artifact',
      downloadedFile: input.downloadedFile,
      version: input.version ?? null,
      packageExtension: input.packageExtension ?? null,
      manifestText: input.manifestText ?? null,
      files: input.files ?? [],
      expectedSha512: input.expectedSha512 ?? null,
      cacheRoot: input.cacheRoot ?? null,
      requirePendingCache: input.requirePendingCache === true,
      maxFileSizeBytes: input.maxFileSizeBytes ?? null
    },
    executable
  )
  if (typeof res.verified !== 'boolean') {
    throw new UpdaterVerifyRustUnavailableError('missing verified in response')
  }
  return {
    verified: res.verified,
    failureKind: res.failureKind,
    recoveryAction: res.recoveryAction,
    expectedSha512: res.expectedSha512,
    actualSha512: res.actualSha512,
    fileSize: res.fileSize,
    manifestVersion: res.manifestVersion,
    error: res.error
  }
}

export async function rustValidateLinuxPackageArtifact(
  input: {
    path: string
    expectedSha512: string
    cacheRoot: string
    maxFileSizeBytes?: number
  },
  executable?: string
): Promise<{ ok: true } | { ok: false; reason: RustLinuxPackageUnavailableReason }> {
  const res = await invokeUpdaterVerify(
    {
      op: 'validate_package_artifact',
      path: input.path,
      expectedSha512: input.expectedSha512,
      cacheRoot: input.cacheRoot,
      maxFileSizeBytes: input.maxFileSizeBytes ?? null
    },
    executable
  )
  if (typeof res.verified !== 'boolean') {
    throw new UpdaterVerifyRustUnavailableError('missing verified in response')
  }
  if (res.verified) {
    return { ok: true }
  }
  const reason = res.packageUnavailableReason
  if (!isRustLinuxPackageUnavailableReason(reason)) {
    throw new UpdaterVerifyRustUnavailableError('missing or invalid packageUnavailableReason')
  }
  return { ok: false, reason }
}

export async function rustIsInUpdaterPendingCache(
  cacheRoot: string,
  filePath: string,
  executable?: string
): Promise<boolean> {
  const res = await invokeUpdaterVerify(
    { op: 'is_in_updater_pending_cache', cacheRoot, filePath },
    executable
  )
  if (typeof res.inPendingCache !== 'boolean') {
    throw new UpdaterVerifyRustUnavailableError('missing inPendingCache in response')
  }
  return res.inPendingCache
}

export async function rustEvaluateInstallPreflight(
  input: RustInstallPreflightInput,
  executable?: string
): Promise<RustInstallPreflightResult> {
  const res = await invokeUpdaterVerify(
    {
      op: 'evaluate_install_preflight',
      input: {
        platform: input.platform,
        installPath: input.installPath,
        pathWritable: input.pathWritable,
        readOnlyVolume: input.readOnlyVolume === true,
        appTranslocated: input.appTranslocated === true,
        blockingInstanceCount: input.blockingInstanceCount ?? 0,
        installerReady: input.installerReady ?? null,
        requiresElevation: input.requiresElevation === true,
        hasElevation: input.hasElevation === true,
        artifactVerified: input.artifactVerified ?? null,
        artifactFailureKind: input.artifactFailureKind ?? null,
        packageType: input.packageType ?? null,
        externallyManaged: input.externallyManaged === true,
        installDirectoryStatus: input.installDirectoryStatus ?? null
      }
    },
    executable
  )
  const preflight = validateRustInstallPreflightResult(res.preflight)
  if (!preflight) {
    throw new UpdaterVerifyRustUnavailableError('missing or invalid preflight in response')
  }
  return preflight
}

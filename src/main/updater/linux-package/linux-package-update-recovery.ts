import os from 'node:os'
import path from 'node:path'
import type {
  LinuxPackageInstallRecovery,
  LinuxRootPackageType
} from '../../../shared/updater/update-status-types'
import type { RustManifestFileEntry } from '../rust-updater-manifest-client'
import { rustResolveExpectedSha512 } from '../rust-updater-manifest-client'
import {
  rustIsInUpdaterPendingCache,
  rustValidateLinuxPackageArtifact
} from '../rust-updater-verify-client'
import { getLinuxRootPackageType } from './linux-update-package-type'
import { buildLinuxPackageInstallCommand } from './linux-package-install-command'

export type LinuxPackageArtifact = {
  packageType: LinuxRootPackageType
  version: string
  path: string
  sha512: string
}

export type LinuxPackageRecoveryUnavailableReason =
  | 'missing'
  | 'not-regular'
  | 'hash-mismatch'
  | 'no-sudo'
  | 'no-package-manager'
  | 'invalid-package-path'
  | 'read-failed'

export type LinuxPackageInstructionsResult =
  | { ok: true; command: string; packageFileName: string }
  | { ok: false; reason: LinuxPackageRecoveryUnavailableReason }

export type LinuxPackageRevealResult =
  | { ok: true; path: string }
  | { ok: false; reason: LinuxPackageRecoveryUnavailableReason }

type ValidationResult =
  | { ok: true; artifact: LinuxPackageArtifact }
  | { ok: false; reason: 'missing' | 'not-regular' | 'hash-mismatch' | 'read-failed' }

let trackedArtifact: LinuxPackageArtifact | null = null
// Deduplicate hashing at the IPC boundary even if clients debounce clicks.
const inFlightValidations = new WeakMap<LinuxPackageArtifact, Promise<ValidationResult>>()

export function getTrackedLinuxPackageArtifact(): LinuxPackageArtifact | null {
  return trackedArtifact
}

export function clearTrackedLinuxPackageArtifact(): void {
  trackedArtifact = null
}

export function clearTrackedLinuxPackageArtifactForOtherVersion(version: unknown): void {
  if (!trackedArtifact) {
    return
  }
  // Missing version metadata does not prove another update cycle has started.
  if (typeof version !== 'string' || version.length === 0) {
    return
  }
  if (version === trackedArtifact.version) {
    return
  }
  trackedArtifact = null
}

const MAX_MANIFEST_FILES = 512

function normalizeManifestFiles(files: unknown): RustManifestFileEntry[] | null {
  if (!Array.isArray(files) || files.length > MAX_MANIFEST_FILES) {
    return null
  }
  const entries: RustManifestFileEntry[] = []
  for (const entry of files) {
    if (typeof entry !== 'object' || entry === null) {
      continue
    }
    const record = entry as {
      url?: unknown
      path?: unknown
      sha512?: unknown
      size?: unknown
    }
    entries.push({
      ...(typeof record.url === 'string' ? { url: record.url } : {}),
      ...(typeof record.path === 'string' ? { path: record.path } : {}),
      ...(typeof record.sha512 === 'string' ? { sha512: record.sha512 } : {}),
      ...(typeof record.size === 'number' ? { size: record.size } : {})
    })
  }
  return entries
}

/** Match electron-updater’s decoded cache filename; reject malformed or conflicting digests in Rust. */
function resolveExpectedSha512(
  files: unknown,
  downloadedFile: string,
  packageType: LinuxRootPackageType
): string | null {
  const manifestFiles = normalizeManifestFiles(files)
  if (!manifestFiles) {
    return null
  }
  return rustResolveExpectedSha512(manifestFiles, downloadedFile, packageType)
}

/** Trust only the release event’s digest; retain the download for manual recovery. */
export function captureLinuxPackageArtifact(event: unknown): LinuxPackageArtifact | null {
  const packageType = getLinuxRootPackageType()
  if (!packageType) {
    return null
  }
  const downloadedFile = (event as { downloadedFile?: unknown })?.downloadedFile
  const version = (event as { version?: unknown })?.version
  if (typeof downloadedFile !== 'string' || !path.isAbsolute(downloadedFile)) {
    return null
  }
  if (!downloadedFile.toLowerCase().endsWith(`.${packageType}`)) {
    return null
  }
  if (typeof version !== 'string' || version.length === 0) {
    return null
  }
  const sha512 = resolveExpectedSha512(
    (event as { files?: unknown })?.files,
    downloadedFile,
    packageType
  )
  // Reject malformed release metadata before offering recovery that cannot validate.
  if (!sha512) {
    // Keep the prior artifact: it has its own digest and is revalidated on use.
    return null
  }
  const artifact = { packageType, version, path: downloadedFile, sha512 }
  trackedArtifact = artifact
  return artifact
}

function getUpdaterCacheRoot(): string {
  // Match electron-updater’s XDG_CACHE_HOME handling, including relative paths.
  return path.resolve(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'))
}

/** Anchor paths under the real cache root to exclude other users’ swap locations; same-user writes remain possible. */
export async function isInUpdaterPendingCache(filePath: string): Promise<boolean> {
  return rustIsInUpdaterPendingCache(getUpdaterCacheRoot(), path.resolve(filePath))
}

async function validateArtifact(artifact: LinuxPackageArtifact): Promise<ValidationResult> {
  const result = rustValidateLinuxPackageArtifact({
    path: artifact.path,
    expectedSha512: artifact.sha512,
    cacheRoot: getUpdaterCacheRoot()
  })
  return result.ok ? { ok: true, artifact } : { ok: false, reason: result.reason }
}

function runValidation(artifact: LinuxPackageArtifact): Promise<ValidationResult> {
  const inFlight = inFlightValidations.get(artifact)
  if (inFlight) {
    return inFlight
  }
  const promise: Promise<ValidationResult> = validateArtifact(artifact).finally(() => {
    if (inFlightValidations.get(artifact) === promise) {
      inFlightValidations.delete(artifact)
    }
  })
  inFlightValidations.set(artifact, promise)
  return promise
}

/** Release-metadata integrity only; a same-user process can still replace the file after validation. */
async function validateTrackedArtifact(
  recovery: LinuxPackageInstallRecovery
): Promise<ValidationResult> {
  const artifact = trackedArtifact
  if (
    !artifact ||
    artifact.version !== recovery.version ||
    artifact.packageType !== recovery.packageType
  ) {
    return { ok: false, reason: 'missing' }
  }
  return runValidation(artifact)
}

export async function resolveLinuxPackageInstallInstructions(
  recovery: LinuxPackageInstallRecovery
): Promise<LinuxPackageInstructionsResult> {
  const validation = await validateTrackedArtifact(recovery)
  if (!validation.ok) {
    return validation
  }
  const { artifact } = validation
  const command = buildLinuxPackageInstallCommand(artifact.packageType, artifact.path)
  if (!command.ok) {
    return command
  }
  return {
    ok: true,
    command: command.command,
    packageFileName: path.basename(artifact.path)
  }
}

export async function resolveLinuxPackageRevealTarget(
  recovery: LinuxPackageInstallRecovery
): Promise<LinuxPackageRevealResult> {
  const validation = await validateTrackedArtifact(recovery)
  if (!validation.ok) {
    return validation
  }
  return { ok: true, path: validation.artifact.path }
}

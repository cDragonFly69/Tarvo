import type { RustManifestFileEntry } from './rust-updater-manifest-client'

export type RustArtifactVerifyFailureKind =
  | 'invalid-request'
  | 'request-too-large'
  | 'invalid-path'
  | 'path-traversal'
  | 'outside-cache-root'
  | 'pending-cache-shape'
  | 'symlink-escape'
  | 'missing'
  | 'not-regular'
  | 'too-large'
  | 'size-mismatch'
  | 'digest-missing'
  | 'digest-invalid'
  | 'digest-mismatch'
  | 'digest-conflict'
  | 'manifest-parse-failed'
  | 'manifest-version-mismatch'
  | 'manifest-file-missing'
  | 'read-failed'

export type RustArtifactRecoveryAction = 'none' | 'redownload' | 'discard-artifact' | 'retry'

export type RustLinuxPackageUnavailableReason =
  | 'missing'
  | 'not-regular'
  | 'hash-mismatch'
  | 'read-failed'

export type RustVerifyDownloadedArtifactInput = {
  downloadedFile: string
  version?: string
  packageExtension?: string
  manifestText?: string
  files?: readonly RustManifestFileEntry[]
  expectedSha512?: string
  cacheRoot?: string
  requirePendingCache?: boolean
  maxFileSizeBytes?: number
}

export type RustDownloadedArtifactVerification = {
  verified: boolean
  failureKind?: RustArtifactVerifyFailureKind
  recoveryAction?: RustArtifactRecoveryAction
  expectedSha512?: string
  actualSha512?: string
  fileSize?: number
  manifestVersion?: string
  error?: string
}

export type RustWindowsInstallDirectoryStatus =
  | 'dedicated'
  | 'not-dedicated'
  | 'contains-whitespace'
  | 'missing'
  | 'not-applicable'

export type RustInstallPreflightInput = {
  platform: string
  installPath: string
  pathWritable: boolean
  readOnlyVolume?: boolean
  appTranslocated?: boolean
  blockingInstanceCount?: number
  installerReady?: boolean
  requiresElevation?: boolean
  hasElevation?: boolean
  artifactVerified?: boolean
  artifactFailureKind?: string
  packageType?: string
  externallyManaged?: boolean
  installDirectoryStatus?: RustWindowsInstallDirectoryStatus
}

export type RustInstallPreflightDecision = 'proceed' | 'wait' | 'block' | 'manual-install'

export type RustInstallPreflightReason =
  | 'ok'
  | 'unsupported-platform'
  | 'invalid-install-path'
  | 'artifact-not-verified'
  | 'artifact-corrupt'
  | 'app-translocated'
  | 'install-path-not-writable'
  | 'read-only-volume'
  | 'insufficient-permissions'
  | 'running-instances'
  | 'installer-not-ready'
  | 'manual-install-required'
  | 'package-marker-unusable'
  | 'externally-managed'

export type RustInstallRecoveryAction =
  | 'none'
  | 'redownload'
  | 'discard-artifact'
  | 'move-app-to-applications'
  | 'grant-permissions'
  | 'choose-writable-volume'
  | 'wait-for-staging'
  | 'close-running-instances'
  | 'relaunch-elevated'
  | 'use-package-manager'
  | 'repair-install'
  | 'use-default-install-directory'

export type RustInstallPreflightResult = {
  decision: RustInstallPreflightDecision
  reason: RustInstallPreflightReason
  recoveryAction: RustInstallRecoveryAction
  allowed: boolean
  requiresManualInstall: boolean
  warnings: string[]
}

export type UpdaterVerifyResponse = {
  ok: boolean
  error?: string
  verified?: boolean
  failureKind?: RustArtifactVerifyFailureKind
  recoveryAction?: RustArtifactRecoveryAction
  expectedSha512?: string
  actualSha512?: string
  fileSize?: number
  manifestVersion?: string
  inPendingCache?: boolean
  packageUnavailableReason?: RustLinuxPackageUnavailableReason
  preflight?: RustInstallPreflightResult
}

const DECISIONS = new Set<string>(['proceed', 'wait', 'block', 'manual-install'])
const REASONS = new Set<string>([
  'ok',
  'unsupported-platform',
  'invalid-install-path',
  'artifact-not-verified',
  'artifact-corrupt',
  'app-translocated',
  'install-path-not-writable',
  'read-only-volume',
  'insufficient-permissions',
  'running-instances',
  'installer-not-ready',
  'manual-install-required',
  'package-marker-unusable',
  'externally-managed'
])
const RECOVERY_ACTIONS = new Set<string>([
  'none',
  'redownload',
  'discard-artifact',
  'move-app-to-applications',
  'grant-permissions',
  'choose-writable-volume',
  'wait-for-staging',
  'close-running-instances',
  'relaunch-elevated',
  'use-package-manager',
  'repair-install',
  'use-default-install-directory'
])
const PACKAGE_REASONS = new Set<string>(['missing', 'not-regular', 'hash-mismatch', 'read-failed'])

export function isRustLinuxPackageUnavailableReason(
  value: unknown
): value is RustLinuxPackageUnavailableReason {
  return typeof value === 'string' && PACKAGE_REASONS.has(value)
}

export function validateRustInstallPreflightResult(
  preflight: RustInstallPreflightResult | undefined
): RustInstallPreflightResult | null {
  if (
    !preflight ||
    !DECISIONS.has(preflight.decision) ||
    !REASONS.has(preflight.reason) ||
    !RECOVERY_ACTIONS.has(preflight.recoveryAction) ||
    typeof preflight.allowed !== 'boolean' ||
    typeof preflight.requiresManualInstall !== 'boolean' ||
    !Array.isArray(preflight.warnings)
  ) {
    return null
  }
  return preflight
}

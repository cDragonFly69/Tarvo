import { accessSync, constants } from 'node:fs'
import { dirname, win32 } from 'node:path'
import { rustEvaluateInstallPreflight } from '../rust-updater-verify-client'
import type {
  RustInstallPreflightResult,
  RustWindowsInstallDirectoryStatus
} from '../updater-verify-contract'
import type { UpdateStatus } from '../../../shared/updater/update-status-types'
import { getDownloadedArtifactVerification } from './updater-download-verify'
import { recordUpdaterLifecycle } from '../updater-lifecycle-diagnostics'
import { inspectWindowsUpdateInstallDirectory } from './windows-update-install-directory'
import {
  getLinuxPackageType,
  isExternallyManagedLinuxInstall
} from '../linux-package/linux-update-package-type'

export type HostInstallPreflightInput = {
  platform: NodeJS.Platform
  installPath: string
  version: string
  pathWritable?: boolean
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

function isPathWritable(installPath: string, platform: NodeJS.Platform): boolean {
  const directory = platform === 'win32' ? win32.dirname(installPath) : dirname(installPath)
  try {
    accessSync(directory, constants.W_OK)
    return true
  } catch {
    return false
  }
}

function isElevatedLinuxInstallPath(installPath: string): boolean {
  return (
    installPath.startsWith('/usr/') ||
    installPath.startsWith('/opt/') ||
    installPath.startsWith('/snap/')
  )
}

export function evaluateHostInstallPreflight(
  input: HostInstallPreflightInput
): RustInstallPreflightResult {
  const verification = getDownloadedArtifactVerification(input.version)
  const artifactVerified =
    input.artifactVerified ?? (verification ? verification.verified : undefined)
  const artifactFailureKind =
    input.artifactFailureKind ??
    (verification && !verification.verified ? (verification.failureKind ?? 'unknown') : undefined)
  const pathWritable = input.pathWritable ?? isPathWritable(input.installPath, input.platform)
  const elevated = process.getuid?.() === 0
  const requiresElevation =
    input.requiresElevation ??
    (input.platform === 'linux' && isElevatedLinuxInstallPath(input.installPath))
  const hasElevation = input.hasElevation ?? elevated
  const appTranslocated =
    input.appTranslocated ??
    (input.platform === 'darwin' && input.installPath.toLowerCase().includes('/apptranslocation/'))
  const packageType =
    input.packageType ?? (input.platform === 'linux' ? getLinuxPackageType() : undefined)
  const externallyManaged =
    input.externallyManaged ?? (input.platform === 'linux' && isExternallyManagedLinuxInstall())
  const installDirectoryStatus =
    input.installDirectoryStatus ??
    (input.platform === 'win32'
      ? inspectWindowsUpdateInstallDirectory(input.platform, input.installPath).status
      : undefined)

  return rustEvaluateInstallPreflight({
    platform: input.platform,
    installPath: input.installPath,
    pathWritable,
    readOnlyVolume: input.readOnlyVolume === true,
    appTranslocated,
    blockingInstanceCount: input.blockingInstanceCount ?? 0,
    installerReady: input.installerReady,
    requiresElevation,
    hasElevation,
    artifactVerified,
    artifactFailureKind,
    packageType,
    externallyManaged,
    installDirectoryStatus
  })
}

export function describeInstallPreflightBlock(result: RustInstallPreflightResult): string {
  switch (result.reason) {
    case 'artifact-corrupt':
    case 'artifact-not-verified':
      return 'The downloaded update failed integrity verification. Download it again.'
    case 'app-translocated':
      return 'Tavro is running from a translocated location. Move Tavro to Applications, reopen it, and try installing the update again.'
    case 'read-only-volume':
      return 'The update install location is on a read-only volume. Move Tavro to a writable location and try again.'
    case 'install-path-not-writable':
      return 'Tavro cannot write to the update install location. Check the folder permissions or install Tavro to a writable location.'
    case 'insufficient-permissions':
      return 'Tavro does not have permission to install the update here. Restart Tavro with sufficient permissions and try again.'
    case 'running-instances':
      return 'Another Tavro process is still using this installation. Close it and try installing the update again.'
    case 'installer-not-ready':
      return 'The update is not ready to install yet. Try again in a moment.'
    case 'manual-install-required':
      return 'This copy of Tavro must be updated with your system package manager.'
    case 'package-marker-unusable':
      return 'Tavro could not verify the installed Linux package format, so it will not install this update automatically. Download the update from the official release page and install it manually.'
    case 'externally-managed':
      return 'This copy of Tavro is managed by your system package manager, so Tavro cannot install updates itself. Update Tavro through your distribution instead.'
    case 'unsupported-platform':
    case 'invalid-install-path':
    case 'ok':
      return 'Tavro could not prepare this update for installation. Download the update again or reinstall Tavro.'
  }
}

export function evaluateNonMacInstallPreflight(pendingVersion: string): UpdateStatus | null {
  let result: RustInstallPreflightResult
  try {
    result = evaluateHostInstallPreflight({
      platform: process.platform,
      installPath: process.execPath,
      version: pendingVersion,
      blockingInstanceCount: 0
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    recordUpdaterLifecycle(
      'install_preflight_unavailable',
      {
        errorType: error instanceof Error ? error.name : typeof error,
        version: pendingVersion || null
      },
      { level: 'warn', message: 'Could not verify update install preflight' }
    )
    return {
      state: 'error',
      ...(pendingVersion ? { version: pendingVersion } : {}),
      retryAction: 'install',
      message: `Could not verify this update before installing: ${detail}`
    }
  }
  if (result.allowed) {
    return null
  }
  recordUpdaterLifecycle(
    'install_preflight_blocked',
    {
      platform: process.platform,
      reason: result.reason,
      recoveryAction: result.recoveryAction,
      version: pendingVersion || null
    },
    { level: 'warn', message: 'Update install was blocked by preflight' }
  )
  return {
    state: 'error',
    ...(pendingVersion ? { version: pendingVersion } : {}),
    ...(result.decision === 'manual-install' ? {} : { retryAction: 'install' as const }),
    message: describeInstallPreflightBlock(result)
  }
}

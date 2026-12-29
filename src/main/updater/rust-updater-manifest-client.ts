import {
  invokeUpdaterPolicySync,
  UpdaterPolicyRustUnavailableError
} from './rust-updater-policy-client'

export type RustManifestFileEntry = {
  url?: string
  path?: string
  sha512?: string
  size?: number
}

export type RustParsedUpdateManifest = {
  version?: string
  releaseDate?: string
  path?: string
  sha512?: string
  minimumMacosVersion?: string
  files: RustManifestFileEntry[]
  assetNames: string[]
}

export type RustUpdateCheckAction =
  | 'blocked-disabled'
  | 'not-available-unpackaged'
  | 'check-local'
  | 'check-pinned'
  | 'check-feed'

export function rustGetPlatformManifestName(platform: string, arch: string): string {
  const res = invokeUpdaterPolicySync({ op: 'get_platform_manifest_name', platform, arch })
  if (!res.manifestName) {
    throw new UpdaterPolicyRustUnavailableError('missing manifestName in response')
  }
  return res.manifestName
}

export function rustClassifyUpdateFailure(message: string): {
  missingManifest: boolean
  releaseTransition: boolean
  assetsPublishing: boolean
  benign: boolean
} {
  const res = invokeUpdaterPolicySync({ op: 'classify_failure', message })
  return {
    missingManifest: Boolean(res.missingManifest),
    releaseTransition: Boolean(res.releaseTransition),
    assetsPublishing: Boolean(res.assetsPublishing),
    benign: Boolean(res.benign)
  }
}

export function rustParseUpdateManifest(manifestText: string): RustParsedUpdateManifest {
  const res = invokeUpdaterPolicySync({ op: 'parse_manifest', manifestText })
  if (!res.manifest) {
    throw new UpdaterPolicyRustUnavailableError('missing manifest in response')
  }
  return res.manifest
}

export function rustResolveExpectedSha512(
  files: readonly RustManifestFileEntry[],
  downloadedFile: string,
  packageExtension: string
): string | null {
  const res = invokeUpdaterPolicySync({
    op: 'resolve_expected_sha512',
    files,
    downloadedFile,
    packageExtension
  })
  return res.expectedSha512 ?? null
}

export function rustDecideUpdateCheckAction(args: {
  updatesEnabled: boolean
  isPackaged: boolean
  hasLocalBuild: boolean
  hasPinnedBuild: boolean
}): RustUpdateCheckAction {
  const res = invokeUpdaterPolicySync({
    op: 'decide_update_check_action',
    updatesEnabled: args.updatesEnabled,
    isPackaged: args.isPackaged,
    hasLocalBuild: args.hasLocalBuild,
    hasPinnedBuild: args.hasPinnedBuild
  })
  if (!res.action) {
    throw new UpdaterPolicyRustUnavailableError('missing action in response')
  }
  return res.action
}

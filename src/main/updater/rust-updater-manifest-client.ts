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

export function rustGetPlatformManifestName(
  platform: string,
  arch: string,
  executable?: string
): string {
  const res = invokeUpdaterPolicySync(
    { op: 'get_platform_manifest_name', platform, arch },
    executable
  )
  if (!res.manifestName) {
    throw new UpdaterPolicyRustUnavailableError('missing manifestName in response')
  }
  return res.manifestName
}

export function rustClassifyUpdateFailure(
  message: string,
  executable?: string
): {
  missingManifest: boolean
  releaseTransition: boolean
  assetsPublishing: boolean
  benign: boolean
} {
  const res = invokeUpdaterPolicySync({ op: 'classify_failure', message }, executable)
  return {
    missingManifest: Boolean(res.missingManifest),
    releaseTransition: Boolean(res.releaseTransition),
    assetsPublishing: Boolean(res.assetsPublishing),
    benign: Boolean(res.benign)
  }
}

export function rustParseUpdateManifest(
  manifestText: string,
  executable?: string
): RustParsedUpdateManifest {
  const res = invokeUpdaterPolicySync({ op: 'parse_manifest', manifestText }, executable)
  if (!res.manifest) {
    throw new UpdaterPolicyRustUnavailableError('missing manifest in response')
  }
  return res.manifest
}

export function rustResolveExpectedSha512(
  files: readonly RustManifestFileEntry[],
  downloadedFile: string,
  packageExtension: string,
  executable?: string
): string | null {
  const res = invokeUpdaterPolicySync(
    { op: 'resolve_expected_sha512', files, downloadedFile, packageExtension },
    executable
  )
  return res.expectedSha512 ?? null
}

export function rustVerifyFileSha512(
  path: string,
  expectedBase64: string,
  executable?: string
): boolean {
  const res = invokeUpdaterPolicySync(
    { op: 'verify_file_sha512', path, expectedBase64 },
    executable
  )
  if (typeof res.verified !== 'boolean') {
    throw new UpdaterPolicyRustUnavailableError('missing verified in response')
  }
  return res.verified
}

export function rustDecideUpdateCheckAction(
  args: {
    updatesEnabled: boolean
    isPackaged: boolean
    hasLocalBuild: boolean
    hasPinnedBuild: boolean
  },
  executable?: string
): RustUpdateCheckAction {
  const res = invokeUpdaterPolicySync(
    {
      op: 'decide_update_check_action',
      updatesEnabled: args.updatesEnabled,
      isPackaged: args.isPackaged,
      hasLocalBuild: args.hasLocalBuild,
      hasPinnedBuild: args.hasPinnedBuild
    },
    executable
  )
  if (!res.action) {
    throw new UpdaterPolicyRustUnavailableError('missing action in response')
  }
  return res.action
}

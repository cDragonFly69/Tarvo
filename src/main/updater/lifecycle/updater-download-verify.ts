import type { UpdateStatus } from '../../../shared/updater/update-status-types'
import type { RustManifestFileEntry } from '../rust-updater-manifest-client'
import { rustVerifyDownloadedArtifact } from '../rust-updater-verify-client'
import type {
  RustArtifactRecoveryAction,
  RustArtifactVerifyFailureKind
} from '../updater-verify-contract'
import { recordUpdaterLifecycle } from '../updater-lifecycle-diagnostics'

const MAX_MANIFEST_FILES = 512
const MAX_TRACKED_VERIFICATIONS = 32

export type DownloadedArtifactInfo = {
  version?: unknown
  downloadedFile?: unknown
  files?: unknown
  sha512?: unknown
}

export type DownloadedArtifactVerificationRecord = {
  verified: boolean
  failureKind?: string
}

export type DownloadedArtifactVerificationOutcome =
  | { status: 'skipped' }
  | {
      status: 'verified'
      expectedSha512?: string
      actualSha512?: string
      fileSize?: number
    }
  | {
      status: 'failed'
      failureKind: RustArtifactVerifyFailureKind
      recoveryAction?: RustArtifactRecoveryAction
      message: string
    }

// Bounded per-version verification ledger shared with the install preflight.
const verifications = new Map<string, DownloadedArtifactVerificationRecord>()

function versionKey(version: unknown): string | null {
  if (typeof version !== 'string') {
    return null
  }
  const trimmed = version.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function recordDownloadedArtifactVerification(
  version: unknown,
  record: DownloadedArtifactVerificationRecord
): void {
  const key = versionKey(version)
  if (!key) {
    return
  }
  if (verifications.has(key)) {
    verifications.delete(key)
  }
  verifications.set(key, record)
  while (verifications.size > MAX_TRACKED_VERIFICATIONS) {
    const oldest = verifications.keys().next().value
    if (typeof oldest !== 'string') {
      break
    }
    verifications.delete(oldest)
  }
}

export function recordDownloadedArtifactVerificationUnavailable(version: unknown): void {
  recordDownloadedArtifactVerification(version, {
    verified: false,
    failureKind: 'verification-unavailable'
  })
}

export function getDownloadedArtifactVerification(
  version: unknown
): DownloadedArtifactVerificationRecord | undefined {
  const key = versionKey(version)
  return key ? verifications.get(key) : undefined
}

export function clearDownloadedArtifactVerifications(): void {
  verifications.clear()
}

function normalizeManifestFiles(files: unknown): RustManifestFileEntry[] | 'too-large' | null {
  if (!Array.isArray(files)) {
    return null
  }
  if (files.length > MAX_MANIFEST_FILES) {
    return 'too-large'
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

export async function verifyDownloadedUpdateArtifact(
  info: DownloadedArtifactInfo,
  executable?: string
): Promise<DownloadedArtifactVerificationOutcome> {
  if (typeof info.downloadedFile !== 'string' || info.downloadedFile.length === 0) {
    return { status: 'skipped' }
  }
  const files = normalizeManifestFiles(info.files)
  if (files === 'too-large') {
    recordDownloadedArtifactVerification(info.version, {
      verified: false,
      failureKind: 'request-too-large'
    })
    return {
      status: 'failed',
      failureKind: 'request-too-large',
      recoveryAction: 'redownload',
      message:
        'The downloaded update failed integrity verification (request-too-large). Download it again.'
    }
  }
  const version = versionKey(info.version) ?? undefined
  // Hashing runs off this thread, so an install requested meanwhile must find the artifact unproven.
  recordDownloadedArtifactVerification(info.version, {
    verified: false,
    failureKind: 'verification-pending'
  })
  const result = await rustVerifyDownloadedArtifact(
    {
      downloadedFile: info.downloadedFile,
      version,
      files: files ?? undefined,
      expectedSha512:
        typeof info.sha512 === 'string' && info.sha512.length > 0 ? info.sha512 : undefined
    },
    executable
  )
  if (result.verified) {
    recordDownloadedArtifactVerification(info.version, { verified: true })
    return {
      status: 'verified',
      expectedSha512: result.expectedSha512,
      actualSha512: result.actualSha512,
      fileSize: result.fileSize
    }
  }
  const failureKind = result.failureKind ?? 'digest-invalid'
  recordDownloadedArtifactVerification(info.version, {
    verified: false,
    failureKind
  })
  return {
    status: 'failed',
    failureKind,
    recoveryAction: result.recoveryAction,
    message: `The downloaded update failed integrity verification (${failureKind}). Download it again.`
  }
}

export type DownloadedUpdateEventVerification =
  | { ok: true }
  | { ok: false; reason: string; status: UpdateStatus }

export async function verifyDownloadedUpdateEvent(
  info: DownloadedArtifactInfo,
  executable?: string
): Promise<DownloadedUpdateEventVerification> {
  try {
    const outcome = await verifyDownloadedUpdateArtifact(info, executable)
    if (outcome.status === 'failed') {
      recordUpdaterLifecycle(
        'update_download_verify_failed',
        {
          version: typeof info.version === 'string' ? info.version : null,
          reason: outcome.failureKind
        },
        { level: 'warn', message: 'Downloaded update failed integrity verification' }
      )
      return {
        ok: false,
        reason: outcome.failureKind,
        status: {
          state: 'error',
          failurePhase: 'download',
          version: typeof info.version === 'string' ? info.version : '',
          retryable: true,
          message: outcome.message
        }
      }
    }
    return { ok: true }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    recordDownloadedArtifactVerificationUnavailable(info.version)
    recordUpdaterLifecycle(
      'update_download_verify_failed',
      {
        version: typeof info.version === 'string' ? info.version : null,
        reason: 'rust-unavailable'
      },
      { level: 'warn', message: 'Downloaded update verification is unavailable' }
    )
    return {
      ok: false,
      reason: 'rust-unavailable',
      status: {
        state: 'error',
        failurePhase: 'download',
        version: typeof info.version === 'string' ? info.version : '',
        retryable: true,
        message: `Could not verify the downloaded update: ${detail}`
      }
    }
  }
}

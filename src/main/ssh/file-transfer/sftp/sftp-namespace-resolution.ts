// Map differing shell/SFTP namespaces, such as Synology /var/services/homes/alice vs /homes/alice. See docs/ssh-relay-sftp-namespace.md.

import type { SFTPWrapper } from 'ssh2'
import { isWindowsRemoteHost } from '../../remote-host/ssh-remote-platform'
import type { RemoteHostPlatform } from '../../remote-host/ssh-remote-platform'
import { redactRelayInstallMarkerTokens } from '../../../managed-server/install/remote-install-marker'
import {
  decideSftpNamespaceRedirectViaRust,
  normalizeSftpStartPathViaRust,
  validateSftpNamespaceMappingViaRust
} from '../../config/rust-remote-ssh-files-bridge'

export type SftpNamespacePathMapping = {
  homeRelativeNamespaceRoot: string
  homeRelativePath: string
  shellProbePath: string
  homeRelativeProbePath: string
}

// Only SSH_FX_NO_SUCH_FILE proves absence; permission/generic/code-less failures stay unknown.
const SFTP_STATUS_NO_SUCH_FILE = 2

type MarkerProbe =
  | { kind: 'present' }
  | { kind: 'absent' }
  | { kind: 'inconclusive'; detail: string }

function joinSftpStartPath(startPath: string, homeRelativePath: string): string {
  return `${startPath.replace(/\/+$/, '')}/${homeRelativePath}`
}

function realpathSftp(sftp: SFTPWrapper, remotePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    sftp.realpath(remotePath, (err, resolved) => {
      if (err) {
        reject(err)
        return
      }
      resolve(resolved)
    })
  })
}

// Preserve unknown lstat results; uncertainty cannot authorize namespace redirect.
function probeMarkerPath(sftp: SFTPWrapper, remotePath: string): Promise<MarkerProbe> {
  return new Promise((resolve) => {
    sftp.lstat(remotePath, (err) => {
      if (!err) {
        resolve({ kind: 'present' })
        return
      }
      const code = (err as { code?: unknown }).code
      if (code === SFTP_STATUS_NO_SUCH_FILE) {
        resolve({ kind: 'absent' })
        return
      }
      resolve({
        kind: 'inconclusive',
        detail:
          typeof code === 'number' ? `status ${code}` : redactRelayInstallMarkerTokens(err.message)
      })
    })
  })
}

function logRetainedShellPath(operation: string, detail: string, shellAbsolutePath: string): void {
  console.warn(
    `[ssh-relay] SFTP namespace discovery inconclusive (${operation}: ${redactRelayInstallMarkerTokens(detail)}); retaining shell path ${redactRelayInstallMarkerTokens(shellAbsolutePath)}`
  )
}

/** Redirect only when the owner marker is proven absent at the shell path and present under SFTP start. Uncertain discovery keeps the original path. */
export async function resolveSftpTransferPath(
  sftp: SFTPWrapper,
  shellAbsolutePath: string,
  mapping: SftpNamespacePathMapping
): Promise<string> {
  const validation = await validateSftpNamespaceMappingViaRust(shellAbsolutePath, mapping)
  if (!validation.valid) {
    throw new Error(
      redactRelayInstallMarkerTokens(validation.error || 'Invalid SFTP namespace mapping')
    )
  }

  let reportedStartPath: unknown
  try {
    reportedStartPath = await realpathSftp(sftp, '.')
  } catch (err) {
    logRetainedShellPath(
      'REALPATH',
      err instanceof Error ? err.message : String(err),
      shellAbsolutePath
    )
    return shellAbsolutePath
  }
  const rawStart = typeof reportedStartPath === 'string' ? reportedStartPath : null
  const startPath = await normalizeSftpStartPathViaRust(rawStart)
  if (!startPath) {
    logRetainedShellPath('REALPATH', 'unusable start directory', shellAbsolutePath)
    return shellAbsolutePath
  }

  const candidatePath = joinSftpStartPath(startPath, mapping.homeRelativePath)
  if (candidatePath === shellAbsolutePath) {
    return shellAbsolutePath
  }

  const shellMarker = await probeMarkerPath(sftp, mapping.shellProbePath)
  const candidateMarker =
    shellMarker.kind === 'absent'
      ? await probeMarkerPath(sftp, joinSftpStartPath(startPath, mapping.homeRelativeProbePath))
      : undefined

  const evaluated = await decideSftpNamespaceRedirectViaRust({
    shellAbsolutePath,
    reportedStartPath: rawStart,
    mapping,
    shellMarker,
    candidateMarker
  })
  if (!evaluated.valid || !evaluated.decision) {
    throw new Error(
      redactRelayInstallMarkerTokens(evaluated.error || 'Invalid SFTP namespace decision')
    )
  }
  if (evaluated.decision.action === 'redirect') {
    console.log(
      `[ssh-relay] SFTP namespace differs; transfer path: ${redactRelayInstallMarkerTokens(evaluated.decision.path)}`
    )
    return evaluated.decision.path
  }
  if (evaluated.decision.inconclusiveOperation && evaluated.decision.inconclusiveDetail) {
    logRetainedShellPath(
      evaluated.decision.inconclusiveOperation,
      evaluated.decision.inconclusiveDetail,
      shellAbsolutePath
    )
  }
  return evaluated.decision.path
}

type SftpTransferPathOptions = {
  hostPlatform?: RemoteHostPlatform
  sftpNamespace?: SftpNamespacePathMapping
}

/** Map only explicitly supplied POSIX namespaces; Windows /C:/ drive paths violate prefix rules. Unmapped calls issue no discovery requests. */
export function resolveSftpTransferPathIfMapped(
  sftp: SFTPWrapper,
  shellAbsolutePath: string,
  options?: SftpTransferPathOptions
): Promise<string> {
  const mapping = options?.sftpNamespace
  if (
    !mapping ||
    (options?.hostPlatform && isWindowsRemoteHost(options.hostPlatform)) ||
    (!options?.hostPlatform && isRecognizableWindowsAbsolutePath(shellAbsolutePath))
  ) {
    return Promise.resolve(shellAbsolutePath)
  }
  return resolveSftpTransferPath(sftp, shellAbsolutePath, mapping)
}

function isRecognizableWindowsAbsolutePath(value: string): boolean {
  return (
    /^[A-Za-z]:[\\/]/u.test(value) ||
    value.startsWith('\\\\') ||
    /^\/[A-Za-z]:\//u.test(value) ||
    /^\/\/[^/]/u.test(value)
  )
}

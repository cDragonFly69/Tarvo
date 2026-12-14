import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { SshResolvedConfig } from '../../config/ssh-g-config-resolution'
import {
  classifySshErrorViaRust,
  type RustSshErrorClassification
} from '../../config/rust-remote-ssh-scheduler-bridge'
import { isHostKeyVerificationError } from '../../host-keys/ssh-host-key-decision'

function readOptionalStringProp(err: Error, prop: 'code' | 'level'): string | undefined {
  if (!(prop in err)) {
    return undefined
  }
  const value: unknown = Reflect.get(err, prop)
  return typeof value === 'string' ? value : undefined
}

function classifyError(
  err: Error,
  target?: Pick<SshTarget, 'gssapiAuthentication'>,
  resolved?: Pick<SshResolvedConfig, 'gssapiAuthentication'> | null
): RustSshErrorClassification {
  return classifySshErrorViaRust({
    message: err.message,
    code: readOptionalStringProp(err, 'code'),
    level: readOptionalStringProp(err, 'level'),
    isHostKeyVerificationError: isHostKeyVerificationError(err),
    targetGssapiAuthentication: target?.gssapiAuthentication,
    resolvedGssapiAuthentication: resolved?.gssapiAuthentication
  })
}

export function isPassphraseError(err: Error): boolean {
  return classifyError(err).isPassphraseError
}

export function isAuthError(err: Error): boolean {
  return classifyError(err).isAuthError
}

export function isAgentFallbackError(err: Error): boolean {
  return classifyError(err).isAgentFallbackError
}

export function isTransientError(err: Error): boolean {
  return classifyError(err).isTransientError
}

export function isSystemSshFallbackError(err: Error): boolean {
  return classifyError(err).isSystemSshFallbackError
}

/** ssh2 supports fewer algorithms than OpenSSH (no host certificates, for one), so no shared algorithm is a client gap. */
export function isSsh2AlgorithmNegotiationError(err: Error): boolean {
  return classifyError(err).isSsh2AlgorithmNegotiationError
}

// ssh2 lacks GSSAPI; use system SSH for config-enabled Kerberos only after auth-shaped failures, preserving network retry semantics.
export function isGssapiSystemSshFallbackCandidate(
  err: Error,
  target: Pick<SshTarget, 'gssapiAuthentication'>,
  resolved: Pick<SshResolvedConfig, 'gssapiAuthentication'> | null
): boolean {
  return classifyError(err, target, resolved).isGssapiSystemSshFallbackCandidate
}

/** Keep broad network recovery in the bounded ladder: widening initial retries multiplies timeouts/key touches. Authentication remains permanent on both paths. */
export function isTransientReconnectError(err: Error): boolean {
  return classifyError(err).isTransientReconnectError
}

export function isDefiniteSystemSshHostFailure(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false
  }
  return classifyError(err).isDefiniteSystemSshHostFailure
}

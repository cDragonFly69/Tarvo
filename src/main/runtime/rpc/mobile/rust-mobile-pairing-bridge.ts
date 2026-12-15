import type {
  ParsedHostAccessLink,
  ParseHostAccessLinkResult,
  RemotePairingEndpointKind
} from '../../../../shared/remote-runtime/pairing/remote-pairing-address'
import type { RemotePairingFailure } from '../../../../shared/remote-runtime/pairing/remote-pairing-verification'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { invokeMobileRemoteSync } from './rust-mobile-remote-bridge'

export function classifyRemotePairingHostnameViaRust(
  hostname: string,
  executable?: string
): RemotePairingEndpointKind {
  const res = invokeMobileRemoteSync<{ endpointKind: RemotePairingEndpointKind }>(
    {
      op: 'pairing_classify_hostname',
      hostname
    },
    executable
  )
  return res.endpointKind
}

export function parseHostAccessLinkViaRust(
  input: string,
  nowMs = Date.now(),
  executable?: string
): ParseHostAccessLinkResult {
  const res = invokeMobileRemoteSync<
    | { ok: true; value: ParsedHostAccessLink }
    | {
        ok: false
        kind: ParseHostAccessLinkResult extends { ok: false; kind: infer K } ? K : string
        message: string
      }
  >(
    {
      op: 'pairing_parse_host_access_link',
      input,
      nowMs
    },
    executable
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust pairing_parse_host_access_link matches ParseHostAccessLinkResult.
  return res as ParseHostAccessLinkResult
}

export function verifyRemotePairingRuntimeStatusViaRust(
  value: unknown,
  clientProtocolVersion: number,
  minCompatibleServerVersion: number,
  executable?: string
): { ok: true; runtimeStatus: RuntimeStatus } | RemotePairingFailure {
  return invokeMobileRemoteSync<{ ok: true; runtimeStatus: RuntimeStatus } | RemotePairingFailure>(
    {
      op: 'pairing_verify_runtime_status',
      value,
      clientProtocolVersion,
      minCompatibleServerVersion
    },
    executable
  )
}

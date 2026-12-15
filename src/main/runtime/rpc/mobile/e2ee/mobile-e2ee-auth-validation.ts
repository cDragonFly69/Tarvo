import type { DesktopMobileE2EEV2Session } from './mobile-e2ee-v2-desktop-session'
import { publicKeyFromBase64 } from '../../../../../shared/remote-runtime/e2ee/node/e2ee-crypto'
import { verifyDeviceProof } from '../../../../../shared/remote-runtime/pairing/device-key-proof'
import {
  classifyE2EEAuthViaRust,
  describeMobileE2EEAuthFailureViaRust
} from '../rust-mobile-auth-budget-bridge'

export type ClassifiedE2EEAuth =
  | { kind: 'token'; deviceToken: string; clientCapabilities?: unknown }
  | { kind: 'device-key'; deviceId: string; deviceProofB64: string; clientCapabilities?: unknown }
  | { kind: 'invalid' }

/** The one parser for e2ee_auth: every accepted shape, nothing mixed. */
export function classifyE2EEAuth(
  plaintext: string,
  v2Session: DesktopMobileE2EEV2Session | null,
  // Direct sockets only: Relay token auth stays the exact mobile shape.
  v2TokenCapabilities = false
): ClassifiedE2EEAuth {
  return classifyE2EEAuthViaRust(
    plaintext,
    v2Session ? v2Session.transcriptHashB64 : null,
    v2TokenCapabilities
  )
}

export type MobileE2EEAuthFailureCode =
  | 'bad_auth'
  | 'unauthorized'
  | 'device_revoked'
  | 'registry_unavailable'
  | 'bad_proof'

export type DeviceKeyResolution<TDevice> =
  | { kind: 'found'; device: TDevice; devicePublicKeyB64: string }
  | { kind: 'unknown' }
  | { kind: 'not-keyed' }
  // The device exists but may not authenticate on this transport (e.g. another Relay binding).
  | { kind: 'refused' }
  | { kind: 'unavailable' }

export function authenticateMobileE2EE<TDevice extends { deviceToken?: string }>(args: {
  plaintext: string
  v2Session: DesktopMobileE2EEV2Session | null
  v2TokenCapabilities?: boolean
  resolveDevice: (token: string) => TDevice | null
  // Absent on a host that does not accept device keys: key auth is then bad_auth, as before.
  resolveDeviceKey?: (deviceId: string) => DeviceKeyResolution<TDevice>
}):
  | { ok: true; device: TDevice; clientCapabilities: unknown }
  | { ok: false; code: MobileE2EEAuthFailureCode; deviceId?: string } {
  const auth = classifyE2EEAuth(args.plaintext, args.v2Session, args.v2TokenCapabilities)
  if (auth.kind === 'token') {
    const device = args.resolveDevice(auth.deviceToken)
    // Why: a keyed row has no token, so presenting one can never match it.
    return device?.deviceToken === auth.deviceToken
      ? { ok: true, device, clientCapabilities: auth.clientCapabilities }
      : { ok: false, code: 'unauthorized' }
  }
  if (auth.kind === 'invalid' || !args.resolveDeviceKey || !args.v2Session) {
    return { ok: false, code: 'bad_auth' }
  }
  const resolution = args.resolveDeviceKey(auth.deviceId)
  if (resolution.kind === 'unavailable') {
    return { ok: false, code: 'registry_unavailable' }
  }
  if (resolution.kind === 'unknown') {
    return { ok: false, code: 'device_revoked', deviceId: auth.deviceId }
  }
  if (resolution.kind === 'not-keyed') {
    return { ok: false, code: 'bad_auth' }
  }
  if (resolution.kind === 'refused') {
    return { ok: false, code: 'unauthorized' }
  }
  const verified = verifyDeviceProof({
    devicePublicKeyB64: resolution.devicePublicKeyB64,
    deviceProofB64: auth.deviceProofB64,
    purpose: 'auth',
    transcriptHashB64: args.v2Session.transcriptHashB64
  })
  return verified
    ? { ok: true, device: resolution.device, clientCapabilities: auth.clientCapabilities }
    : { ok: false, code: 'bad_proof' }
}

// Seal revocation so only the pinned host can make clients delete keys; storage failures must not become Unauthorized re-pair prompts.
export function describeMobileE2EEAuthFailure(failure: {
  code: MobileE2EEAuthFailureCode
  deviceId?: string
}): { sealedError: unknown; closeReason: string } {
  return describeMobileE2EEAuthFailureViaRust(failure.code, failure.deviceId)
}

export function decodeMobileE2EEPublicKey(value: string): Uint8Array | null {
  try {
    return publicKeyFromBase64(value)
  } catch {
    return null
  }
}

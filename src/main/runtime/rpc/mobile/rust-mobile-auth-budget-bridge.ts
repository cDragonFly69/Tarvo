import { invokeMobileRemoteSync } from './rust-mobile-remote-bridge'

export type RustClassifiedE2EEAuth =
  | { kind: 'token'; deviceToken: string; clientCapabilities?: unknown }
  | { kind: 'device-key'; deviceId: string; deviceProofB64: string; clientCapabilities?: unknown }
  | { kind: 'invalid' }

export function classifyE2EEAuthViaRust(
  plaintext: string,
  v2TranscriptHashB64: string | null,
  v2TokenCapabilities = false,
  executable?: string
): RustClassifiedE2EEAuth {
  return invokeMobileRemoteSync<RustClassifiedE2EEAuth>(
    {
      op: 'e2ee_classify_auth',
      plaintext,
      v2TranscriptHashB64,
      v2TokenCapabilities
    },
    executable
  )
}

export function describeMobileE2EEAuthFailureViaRust(
  code: string,
  deviceId?: string,
  executable?: string
): { sealedError: unknown; closeReason: string } {
  return invokeMobileRemoteSync<{ sealedError: unknown; closeReason: string }>(
    {
      op: 'e2ee_describe_auth_failure',
      code,
      deviceId: deviceId ?? null
    },
    executable
  )
}

export type RustUnpairedDeviceAuthThrottleState = {
  failureThreshold: number
  windowMs: number
  failureTimestamps: number[]
  triggered: boolean
}

export function recordUnpairedDeviceAuthFailureViaRust(
  state: RustUnpairedDeviceAuthThrottleState,
  nowMs: number,
  executable?: string
): { fired: boolean; state: RustUnpairedDeviceAuthThrottleState } {
  return invokeMobileRemoteSync<{ fired: boolean; state: RustUnpairedDeviceAuthThrottleState }>(
    {
      op: 'e2ee_auth_throttle_record',
      state,
      nowMs
    },
    executable
  )
}

export type RustMobileE2EEOutboundBudgetState = {
  maxBufferedBytes: number
  maxQueuedBytes: number
  maxQueuedFrames: number
  maxSocketSources: number
  queuedBytes: number
  queuedFrames: number
  socketBuffered: Record<string, number>
}

export function claimMobileE2EEOutboundBudgetViaRust(
  state: RustMobileE2EEOutboundBudgetState,
  bytes: number,
  executable?: string
): { granted: boolean; state: RustMobileE2EEOutboundBudgetState } {
  return invokeMobileRemoteSync<{ granted: boolean; state: RustMobileE2EEOutboundBudgetState }>(
    {
      op: 'outbound_budget_claim',
      state,
      bytes
    },
    executable
  )
}

export function releaseMobileE2EEOutboundBudgetViaRust(
  state: RustMobileE2EEOutboundBudgetState,
  bytes: number,
  executable?: string
): { state: RustMobileE2EEOutboundBudgetState } {
  return invokeMobileRemoteSync<{ state: RustMobileE2EEOutboundBudgetState }>(
    {
      op: 'outbound_budget_release',
      state,
      bytes
    },
    executable
  )
}

export function canSendMobileE2EEOutboundBudgetViaRust(
  state: RustMobileE2EEOutboundBudgetState,
  bytes: number,
  executable?: string
): boolean {
  const res = invokeMobileRemoteSync<{ canSend: boolean }>(
    {
      op: 'outbound_budget_can_send',
      state,
      bytes
    },
    executable
  )
  return res.canSend
}

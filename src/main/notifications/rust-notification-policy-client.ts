import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import { readPrimedDesktopStartupHandshake } from '../rust-runtime/rust-desktop-startup-handshake-client'

const NOTIFICATION_POLICY_BRIDGE_TIMEOUT_MS = 5_000
const NOTIFICATION_POLICY_BRIDGE_MAX_OUTPUT_BYTES = 1024 * 1024

export type NotificationCooldownEntry = {
  key: string
  timestampMs: number
}

export type QuietHoursWindow = {
  enabled: boolean
  startMinutes: number
  endMinutes: number
  nowMinutes: number
}

export type NotificationPolicySettings = {
  enabled: boolean
  agentTaskComplete: boolean
  agentNeedsInput: boolean
  terminalBell: boolean
  suppressWhenFocused: boolean
  mutedNotificationSourceIds: readonly string[]
  quietHours?: QuietHoursWindow
  respectOsFocusMode?: boolean
}

export type NotificationDeliveryEvalInput = {
  source: string
  agentState?: string
  priority?: string
  attentionKind?: string
  executionHost?: string
  attentionKey?: string
  worktreeId?: string
  worktreeLabel?: string
  notificationSourceId?: string
  isActiveWorktree?: boolean
  windowVisible?: boolean
  windowFocused?: boolean
  osFocusActive?: boolean
  wasRead?: boolean
  mobileDeliveredByHost?: boolean
  hasMobileDispatcher?: boolean
  notificationSupported?: boolean
  nowMs: number
  cooldownMs?: number
  maxCooldownKeys?: number
  settings: NotificationPolicySettings
  recentDesktopCooldowns?: readonly NotificationCooldownEntry[]
  recentMobileCooldowns?: readonly NotificationCooldownEntry[]
}

export type NotificationDeliveryDecision = {
  shouldDeliverDesktop: boolean
  suppressReason?: string
  desktopAllowed: boolean
  hostMuted: boolean
  shouldSetTrayAttention: boolean
  shouldDispatchMobile: boolean
  urgentNeedsYou: boolean
  bypassCooldown: boolean
  bypassQuietHours: boolean
  bypassReadInterval: boolean
  flushImmediately: boolean
  desktopDedupeKey: string
  mobileDedupeKey: string
  updatedDesktopCooldowns: NotificationCooldownEntry[]
  updatedMobileCooldowns: NotificationCooldownEntry[]
}

export class NotificationPolicyRustUnavailableError extends Error {
  readonly code = 'NOTIFICATION_POLICY_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-notification-policy is unavailable: ${detail}`)
    this.name = 'NotificationPolicyRustUnavailableError'
  }
}

export function resolveNotificationPolicyRustExecutable(executable?: string): string {
  if (executable) {
    return executable
  }
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

type NotificationPolicyResponse = {
  ok: boolean
  error?: string
  decision?: NotificationDeliveryDecision
  allowed?: boolean
  updatedCooldowns?: NotificationCooldownEntry[]
  focusActive?: boolean
  away?: boolean | null
}

function invokeNotificationPolicySync(
  payload: Record<string, unknown>,
  executable?: string
): NotificationPolicyResponse {
  const primed = readPrimedDesktopStartupHandshake('notification-policy', payload)
  if (primed) {
    if (primed.ok === false) {
      throw new NotificationPolicyRustUnavailableError(
        typeof primed.error === 'string' ? primed.error : 'primed response failed'
      )
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: primed response came from the same Rust desktop-notification-policy handler.
    return primed as unknown as NotificationPolicyResponse
  }
  const binaryPath = resolveNotificationPolicyRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new NotificationPolicyRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-notification-policy'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: NOTIFICATION_POLICY_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: NOTIFICATION_POLICY_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new NotificationPolicyRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new NotificationPolicyRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new NotificationPolicyRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: NotificationPolicyResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-notification-policy emits NotificationPolicyResponse JSON.
    parsed = JSON.parse(stdout) as NotificationPolicyResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new NotificationPolicyRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new NotificationPolicyRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustEvaluateNotificationDelivery(
  input: NotificationDeliveryEvalInput,
  executable?: string
): NotificationDeliveryDecision {
  const res = invokeNotificationPolicySync({ op: 'evaluate_delivery', input }, executable)
  if (!res.decision) {
    throw new NotificationPolicyRustUnavailableError('missing decision field in response')
  }
  return res.decision
}

export function rustReserveNotificationCooldown(
  entries: readonly NotificationCooldownEntry[],
  dedupeKey: string,
  nowMs: number,
  options?: { cooldownMs?: number; maxKeys?: number; executable?: string }
): { allowed: boolean; updatedCooldowns: NotificationCooldownEntry[] } {
  const res = invokeNotificationPolicySync(
    {
      op: 'reserve_cooldown',
      entries,
      dedupeKey,
      nowMs,
      ...(options?.cooldownMs !== undefined ? { cooldownMs: options.cooldownMs } : {}),
      ...(options?.maxKeys !== undefined ? { maxKeys: options.maxKeys } : {})
    },
    options?.executable
  )
  if (typeof res.allowed !== 'boolean' || !res.updatedCooldowns) {
    throw new NotificationPolicyRustUnavailableError(
      'missing allowed/updatedCooldowns fields in response'
    )
  }
  return { allowed: res.allowed, updatedCooldowns: res.updatedCooldowns }
}

export function rustParseMacosFocusAssertions(rawJson: string, executable?: string): boolean {
  const res = invokeNotificationPolicySync({ op: 'parse_macos_focus', rawJson }, executable)
  if (typeof res.focusActive !== 'boolean') {
    throw new NotificationPolicyRustUnavailableError('missing focusActive field in response')
  }
  return res.focusActive
}

export function rustClassifyWindowsFocusAssist(profile: number, executable?: string): boolean {
  const res = invokeNotificationPolicySync({ op: 'classify_windows_focus', profile }, executable)
  if (typeof res.focusActive !== 'boolean') {
    throw new NotificationPolicyRustUnavailableError('missing focusActive field in response')
  }
  return res.focusActive
}

export function rustComputeDesktopAway(
  idleState: string | undefined,
  idleSeconds: number | undefined,
  thresholdSeconds: number,
  executable?: string
): boolean | undefined {
  const res = invokeNotificationPolicySync(
    {
      op: 'compute_desktop_away',
      ...(idleState !== undefined ? { idleState } : {}),
      ...(idleSeconds !== undefined && Number.isFinite(idleSeconds) ? { idleSeconds } : {}),
      thresholdSeconds
    },
    executable
  )
  if (res.away === undefined || res.away === null) {
    return undefined
  }
  return res.away
}

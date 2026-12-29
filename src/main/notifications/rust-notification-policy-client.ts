import { callRustInprocess } from '../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../shared/errors/error-message'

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
    super(`tavro-rust desktop-notification-policy failed: ${detail}`)
    this.name = 'NotificationPolicyRustUnavailableError'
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
  payload: Record<string, unknown>
): NotificationPolicyResponse {
  let parsed: NotificationPolicyResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-notification-policy emits NotificationPolicyResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-notification-policy', `${JSON.stringify(payload)}\n`)
    ) as NotificationPolicyResponse
  } catch (error) {
    throw new NotificationPolicyRustUnavailableError(errorMessage(error))
  }

  if (!parsed.ok) {
    throw new NotificationPolicyRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustEvaluateNotificationDelivery(
  input: NotificationDeliveryEvalInput
): NotificationDeliveryDecision {
  const res = invokeNotificationPolicySync({ op: 'evaluate_delivery', input })
  if (!res.decision) {
    throw new NotificationPolicyRustUnavailableError('missing decision field in response')
  }
  return res.decision
}

export function rustReserveNotificationCooldown(
  entries: readonly NotificationCooldownEntry[],
  dedupeKey: string,
  nowMs: number,
  options?: { cooldownMs?: number; maxKeys?: number }
): { allowed: boolean; updatedCooldowns: NotificationCooldownEntry[] } {
  const res = invokeNotificationPolicySync({
    op: 'reserve_cooldown',
    entries,
    dedupeKey,
    nowMs,
    ...(options?.cooldownMs !== undefined ? { cooldownMs: options.cooldownMs } : {}),
    ...(options?.maxKeys !== undefined ? { maxKeys: options.maxKeys } : {})
  })
  if (typeof res.allowed !== 'boolean' || !res.updatedCooldowns) {
    throw new NotificationPolicyRustUnavailableError(
      'missing allowed/updatedCooldowns fields in response'
    )
  }
  return { allowed: res.allowed, updatedCooldowns: res.updatedCooldowns }
}

export function rustParseMacosFocusAssertions(rawJson: string): boolean {
  const res = invokeNotificationPolicySync({ op: 'parse_macos_focus', rawJson })
  if (typeof res.focusActive !== 'boolean') {
    throw new NotificationPolicyRustUnavailableError('missing focusActive field in response')
  }
  return res.focusActive
}

export function rustClassifyWindowsFocusAssist(profile: number): boolean {
  const res = invokeNotificationPolicySync({ op: 'classify_windows_focus', profile })
  if (typeof res.focusActive !== 'boolean') {
    throw new NotificationPolicyRustUnavailableError('missing focusActive field in response')
  }
  return res.focusActive
}

export function rustComputeDesktopAway(
  idleState: string | undefined,
  idleSeconds: number | undefined,
  thresholdSeconds: number
): boolean | undefined {
  const res = invokeNotificationPolicySync({
    op: 'compute_desktop_away',
    ...(idleState !== undefined ? { idleState } : {}),
    ...(idleSeconds !== undefined && Number.isFinite(idleSeconds) ? { idleSeconds } : {}),
    thresholdSeconds
  })
  if (res.away === undefined || res.away === null) {
    return undefined
  }
  return res.away
}

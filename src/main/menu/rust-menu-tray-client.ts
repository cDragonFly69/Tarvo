import { callRustInprocess } from '../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../shared/errors/error-message'

export type CheckForUpdatesModifiers = {
  triggeredByAccelerator?: boolean
  altKey?: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
}

export type CheckForUpdatesAction = {
  includePrerelease: boolean
  includePerfPrerelease: boolean
  localBuild: boolean
}

export type MenuRuleInput = {
  platform: string
  appUpdatesEnabled: boolean
  publisherServicesEnabled: boolean
  hasQuitHandler: boolean
  hasQuitAndStopAllSessions: boolean
  currentAppearanceDefaultOn?: boolean
  checkForUpdatesModifiers?: CheckForUpdatesModifiers
}

export type MenuRuleResult = {
  isMac: boolean
  checkForUpdatesVisible: boolean
  featureTourVisible: boolean
  setupGuideVisible: boolean
  crashReportVisible: boolean
  quitAndStopAllSessionsVisible: boolean
  quitAccelerator?: string
  registerUndoRedoAccelerators: boolean
  registerMinimizeAccelerator: boolean
  nextDefaultOnAppearanceValue: boolean
  checkForUpdatesAction?: CheckForUpdatesAction
}

export type MenuAcceleratorEntry = {
  actionId: string
  accelerator: string
  enabled?: boolean
  registerAccelerator?: boolean
}

export type AcceleratorConflict = {
  normalizedAccelerator: string
  actionIds: string[]
  kind: string
  reason: string
}

export type AcceleratorConflictResult = {
  conflicts: AcceleratorConflict[]
  evaluatedCount: number
  truncated: boolean
}

export type TrayStateInput = {
  platform: string
  isDevInstance: boolean
  devInstanceLabel?: string | null
  publisherServicesEnabled?: boolean
  hasQuitAndStopAllSessions?: boolean
  attentionActive?: boolean
  needsYouCount?: number
  waitingInputCount?: number
  unreadCount?: number
  bellActive?: boolean
  activityWaitingLabel?: string
  activityWaitingSuffix?: string
}

export type TrayStateReduction = {
  traySupported: boolean
  baseTooltip: string
  tooltip: string
  attentionActive: boolean
  priority: 'needs_you' | 'waiting_input' | 'bell' | 'unread' | 'idle'
  badgeCount: number
  badgeLabel: string
  showContextMenuSettings: boolean
  showContextMenuUpdates: boolean
  showQuitAndStopAllSessions: boolean
}

export class MenuTrayRustUnavailableError extends Error {
  readonly code = 'MENU_TRAY_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-menu-tray failed: ${detail}`)
    this.name = 'MenuTrayRustUnavailableError'
  }
}

type MenuTrayResponse = {
  ok: boolean
  error?: string
  menuState?: MenuRuleResult
  acceleratorConflicts?: AcceleratorConflictResult
  trayState?: TrayStateReduction
}

function invokeMenuTraySync(payload: Record<string, unknown>): MenuTrayResponse {
  let parsed: MenuTrayResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-menu-tray emits MenuTrayResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-menu-tray', `${JSON.stringify(payload)}\n`)
    ) as MenuTrayResponse
  } catch (error) {
    throw new MenuTrayRustUnavailableError(errorMessage(error))
  }

  if (!parsed.ok) {
    throw new MenuTrayRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustEvaluateMenuState(input: MenuRuleInput): MenuRuleResult {
  const res = invokeMenuTraySync({ op: 'evaluate_menu_state', input })
  if (!res.menuState) {
    throw new MenuTrayRustUnavailableError('missing menuState field in response')
  }
  return res.menuState
}

export function rustDetectAcceleratorConflicts(
  platform: string,
  entries: readonly MenuAcceleratorEntry[]
): AcceleratorConflictResult {
  const res = invokeMenuTraySync({ op: 'detect_accelerator_conflicts', platform, entries })
  if (!res.acceleratorConflicts) {
    throw new MenuTrayRustUnavailableError('missing acceleratorConflicts field in response')
  }
  return res.acceleratorConflicts
}

export function rustEvaluateCheckForUpdatesClick(
  platform: string,
  event: {
    triggeredByAccelerator?: boolean
    altKey?: boolean
    metaKey?: boolean
    ctrlKey?: boolean
    shiftKey?: boolean
  }
): CheckForUpdatesAction {
  const result = rustEvaluateMenuState({
    platform,
    appUpdatesEnabled: true,
    publisherServicesEnabled: true,
    hasQuitHandler: false,
    hasQuitAndStopAllSessions: false,
    checkForUpdatesModifiers: {
      triggeredByAccelerator: Boolean(event.triggeredByAccelerator),
      altKey: event.altKey === true,
      metaKey: event.metaKey === true,
      ctrlKey: event.ctrlKey === true,
      shiftKey: event.shiftKey === true
    }
  })
  return (
    result.checkForUpdatesAction ?? {
      includePrerelease: false,
      includePerfPrerelease: false,
      localBuild: false
    }
  )
}

export function rustNextDefaultOnAppearanceValue(current: boolean | undefined): boolean {
  return rustEvaluateMenuState({
    platform: process.platform,
    appUpdatesEnabled: false,
    publisherServicesEnabled: false,
    hasQuitHandler: false,
    hasQuitAndStopAllSessions: false,
    ...(current !== undefined ? { currentAppearanceDefaultOn: current } : {})
  }).nextDefaultOnAppearanceValue
}

export function rustReduceTrayState(input: TrayStateInput): TrayStateReduction {
  const res = invokeMenuTraySync({ op: 'reduce_tray_state', input })
  if (!res.trayState) {
    throw new MenuTrayRustUnavailableError('missing trayState field in response')
  }
  return res.trayState
}

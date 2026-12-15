import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import { readPrimedDesktopStartupHandshake } from '../rust-runtime/rust-desktop-startup-handshake-client'

const MENU_TRAY_BRIDGE_TIMEOUT_MS = 5_000
const MENU_TRAY_BRIDGE_MAX_OUTPUT_BYTES = 1024 * 1024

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
    super(`tavro-rust desktop-menu-tray is unavailable: ${detail}`)
    this.name = 'MenuTrayRustUnavailableError'
  }
}

export function resolveMenuTrayRustExecutable(executable?: string): string {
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

type MenuTrayResponse = {
  ok: boolean
  error?: string
  menuState?: MenuRuleResult
  acceleratorConflicts?: AcceleratorConflictResult
  trayState?: TrayStateReduction
}

function invokeMenuTraySync(
  payload: Record<string, unknown>,
  executable?: string
): MenuTrayResponse {
  const primed = readPrimedDesktopStartupHandshake('menu-tray', payload)
  if (primed) {
    if (primed.ok === false) {
      throw new MenuTrayRustUnavailableError(
        typeof primed.error === 'string' ? primed.error : 'primed response failed'
      )
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: primed response came from the same Rust desktop-menu-tray handler.
    return primed as unknown as MenuTrayResponse
  }
  const binaryPath = resolveMenuTrayRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new MenuTrayRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-menu-tray'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: MENU_TRAY_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: MENU_TRAY_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new MenuTrayRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new MenuTrayRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new MenuTrayRustUnavailableError(stderr || `exited with status ${String(result.code)}`)
  }

  let parsed: MenuTrayResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-menu-tray emits MenuTrayResponse JSON.
    parsed = JSON.parse(stdout) as MenuTrayResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new MenuTrayRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new MenuTrayRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustEvaluateMenuState(input: MenuRuleInput, executable?: string): MenuRuleResult {
  const res = invokeMenuTraySync({ op: 'evaluate_menu_state', input }, executable)
  if (!res.menuState) {
    throw new MenuTrayRustUnavailableError('missing menuState field in response')
  }
  return res.menuState
}

export function rustDetectAcceleratorConflicts(
  platform: string,
  entries: readonly MenuAcceleratorEntry[],
  executable?: string
): AcceleratorConflictResult {
  const res = invokeMenuTraySync(
    { op: 'detect_accelerator_conflicts', platform, entries },
    executable
  )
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
  },
  executable?: string
): CheckForUpdatesAction {
  const result = rustEvaluateMenuState(
    {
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
    },
    executable
  )
  return (
    result.checkForUpdatesAction ?? {
      includePrerelease: false,
      includePerfPrerelease: false,
      localBuild: false
    }
  )
}

export function rustNextDefaultOnAppearanceValue(
  current: boolean | undefined,
  executable?: string
): boolean {
  return rustEvaluateMenuState(
    {
      platform: process.platform,
      appUpdatesEnabled: false,
      publisherServicesEnabled: false,
      hasQuitHandler: false,
      hasQuitAndStopAllSessions: false,
      ...(current !== undefined ? { currentAppearanceDefaultOn: current } : {})
    },
    executable
  ).nextDefaultOnAppearanceValue
}

export function rustReduceTrayState(
  input: TrayStateInput,
  executable?: string
): TrayStateReduction {
  const res = invokeMenuTraySync({ op: 'reduce_tray_state', input }, executable)
  if (!res.trayState) {
    throw new MenuTrayRustUnavailableError('missing trayState field in response')
  }
  return res.trayState
}

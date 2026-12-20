import { afterEach, describe, expect, it } from 'vitest'
import { runProcessSync } from '@tavro/process-host'
import {
  DesktopStartupHandshakeRustUnavailableError,
  clearPrimedDesktopStartupHandshakeForTests,
  primeDesktopStartupHandshake,
  readPrimedDesktopStartupHandshake,
  resolveDesktopStartupHandshakeRustExecutable,
  runDesktopStartupHandshake
} from './rust-desktop-startup-handshake-client'
import {
  MenuTrayRustUnavailableError,
  rustEvaluateMenuState,
  type MenuRuleInput
} from '../menu/rust-menu-tray-client'
import {
  rustRectHasVisibleAreaOnAnyDisplay,
  type DisplayWorkArea,
  type WindowRect
} from '../window/presentation/rust-window-bounds-client'
import {
  NotificationPolicyRustUnavailableError,
  rustComputeDesktopAway
} from '../notifications/rust-notification-policy-client'

const MISSING_BINARY = '/nonexistent/tavro-rust-startup-handshake-missing'

afterEach(() => {
  clearPrimedDesktopStartupHandshakeForTests()
})

const rect: WindowRect = { x: 100, y: 100, width: 900, height: 600 }
const displays: DisplayWorkArea[] = [{ x: 0, y: 0, width: 1440, height: 900 }]
const menuInput: MenuRuleInput = {
  platform: 'darwin',
  appUpdatesEnabled: true,
  publisherServicesEnabled: false,
  hasQuitHandler: true,
  hasQuitAndStopAllSessions: false
}

describe('desktop startup handshake batch (real tavro-rust binary)', () => {
  it('preserves existing capabilities and registers all integrated capabilities', () => {
    const res = runProcessSync({
      program: resolveDesktopStartupHandshakeRustExecutable(),
      args: ['capabilities'],
      timeoutMs: 5_000,
      maxOutputBytes: 1024 * 1024
    })
    expect(res.code).toBe(0)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: capabilities emits implemented string[].
    const parsed = JSON.parse(res.stdout) as { implemented: string[] }
    expect(parsed.implemented).toHaveLength(109)
    expect(new Set(parsed.implemented).size).toBe(109)
    expect(parsed.implemented).toEqual(
      expect.arrayContaining([
        'desktop.window-bounds',
        'desktop.menu-rules',
        'desktop.tray-state',
        'desktop.notification-policy',
        'desktop.updater-verify',
        'history.session-journal-read',
        'history.session-journal-write',
        'desktop.startup-handshake',
        'session.domain-list',
        'runtime.terminal-daemon',
        'models.ccswitch-bridge',
        'workspace.file-watch',
        'runtime.multiplex'
      ])
    )
  })

  it('returns the same responses as standalone window, menu and notification handlers', async () => {
    const standaloneMenu = rustEvaluateMenuState(menuInput)
    const standaloneVisible = rustRectHasVisibleAreaOnAnyDisplay(rect, 200, 100, displays)
    const standaloneAway = rustComputeDesktopAway('idle', 100, 50)
    const requests = [
      {
        id: 'window',
        command: 'window-bounds' as const,
        payload: {
          op: 'has_visible_area',
          rect,
          minVisibleWidth: 200,
          minVisibleHeight: 100,
          displays
        }
      },
      {
        id: 'menu',
        command: 'menu-tray' as const,
        payload: { op: 'evaluate_menu_state', input: menuInput }
      },
      {
        id: 'notification',
        command: 'notification-policy' as const,
        payload: {
          op: 'compute_desktop_away',
          idleState: 'idle',
          idleSeconds: 100,
          thresholdSeconds: 50
        }
      }
    ]
    const results = await primeDesktopStartupHandshake(requests)
    expect(results.get('window')).toMatchObject({ ok: true, visible: standaloneVisible })
    expect(results.get('menu')?.menuState).toEqual(standaloneMenu)
    expect(results.get('notification')).toMatchObject({ ok: true, away: standaloneAway })
    expect(readPrimedDesktopStartupHandshake('menu-tray', requests[1]!.payload)).toMatchObject({
      ok: true,
      menuState: standaloneMenu
    })
  })

  it('serves primed startup queries without spawning and fails closed on unprimed or missing binary', async () => {
    await primeDesktopStartupHandshake([
      {
        id: 'menu',
        command: 'menu-tray',
        payload: { op: 'evaluate_menu_state', input: menuInput }
      },
      {
        id: 'window',
        command: 'window-bounds',
        payload: {
          op: 'has_visible_area',
          rect,
          minVisibleWidth: 200,
          minVisibleHeight: 100,
          displays
        }
      }
    ])
    const previous = process.env.TAVRO_RUST_RUNTIME_PATH
    process.env.TAVRO_RUST_RUNTIME_PATH = MISSING_BINARY
    try {
      expect(rustEvaluateMenuState(menuInput)).toMatchObject({ isMac: true })
      expect(rustRectHasVisibleAreaOnAnyDisplay(rect, 200, 100, displays)).toBe(true)
      expect(() => rustEvaluateMenuState({ ...menuInput, platform: 'win32' })).toThrow(
        MenuTrayRustUnavailableError
      )
      expect(() => rustComputeDesktopAway('idle', 100, 50)).toThrow(
        NotificationPolicyRustUnavailableError
      )
      await expect(
        runDesktopStartupHandshake([
          {
            id: 'menu',
            command: 'menu-tray',
            payload: { op: 'evaluate_menu_state', input: menuInput }
          }
        ])
      ).rejects.toThrow(DesktopStartupHandshakeRustUnavailableError)
      await expect(
        primeDesktopStartupHandshake([
          {
            id: 'menu',
            command: 'menu-tray',
            payload: { op: 'evaluate_menu_state', input: menuInput }
          }
        ])
      ).rejects.toThrow(DesktopStartupHandshakeRustUnavailableError)
      expect(
        readPrimedDesktopStartupHandshake('menu-tray', {
          op: 'evaluate_menu_state',
          input: menuInput
        })
      ).toBeUndefined()
    } finally {
      if (previous === undefined) {
        delete process.env.TAVRO_RUST_RUNTIME_PATH
      } else {
        process.env.TAVRO_RUST_RUNTIME_PATH = previous
      }
    }
  })

  it('rejects malformed batches and unknown commands explicitly', async () => {
    await expect(runDesktopStartupHandshake([])).rejects.toThrow(
      DesktopStartupHandshakeRustUnavailableError
    )
    await expect(
      runDesktopStartupHandshake([
        {
          id: 'bad',
          command: 'menu-tray',
          // payload missing required op is rejected per op.
          payload: {}
        }
      ])
    ).rejects.toThrow(DesktopStartupHandshakeRustUnavailableError)
    await expect(
      runDesktopStartupHandshake(
        Array.from({ length: 17 }, (_, index) => ({
          id: `op-${index}`,
          command: 'menu-tray' as const,
          payload: { op: 'evaluate_menu_state', input: menuInput }
        }))
      )
    ).rejects.toThrow(DesktopStartupHandshakeRustUnavailableError)
  })
})

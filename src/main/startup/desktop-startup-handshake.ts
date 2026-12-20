import { screen } from 'electron'
import {
  TAVRO_APP_UPDATES_ENABLED,
  TAVRO_PUBLISHER_SERVICES_ENABLED
} from '../../shared/product/tavro-publisher-services'
import { primeDesktopStartupHandshake } from '../rust-runtime/rust-desktop-startup-handshake-client'
import type { DesktopStartupHandshakeRequest } from '../rust-runtime/rust-desktop-startup-handshake-client'
import { MIN_HEIGHT, MIN_WIDTH } from '../window/main-window/main-window-visual-lifecycle'
import { logStartupMilestone } from './diagnostics/startup-diagnostics'
import { getAppMenuQuitHandlers } from './main-window/main-window-actions'
import { mainProcessState as state } from './main-process-state'

/** One batch replaces the startup menu and window-bounds tavro-rust spawns; payloads match the standalone callers byte for byte. */
export async function primeDesktopStartupQueries(): Promise<void> {
  const requests: DesktopStartupHandshakeRequest[] = []
  const quitHandlers = getAppMenuQuitHandlers()
  requests.push({
    id: 'startup-menu',
    command: 'menu-tray',
    payload: {
      op: 'evaluate_menu_state',
      input: {
        platform: process.platform,
        appUpdatesEnabled: TAVRO_APP_UPDATES_ENABLED,
        publisherServicesEnabled: TAVRO_PUBLISHER_SERVICES_ENABLED,
        hasQuitHandler: Boolean(quitHandlers.onQuit),
        hasQuitAndStopAllSessions: Boolean(quitHandlers.onQuitAndStopAllSessions)
      }
    }
  })
  const rawSavedBounds = state.nativeSettings?.getUI().windowBounds
  if (rawSavedBounds && rawSavedBounds.width > MIN_WIDTH && rawSavedBounds.height > MIN_HEIGHT) {
    let displays: { x: number; y: number; width: number; height: number }[] = []
    try {
      displays = screen.getAllDisplays().map((display) => display.workArea)
    } catch {
      displays = []
    }
    requests.push({
      id: 'startup-window-bounds',
      command: 'window-bounds',
      payload: {
        op: 'has_visible_area',
        rect: rawSavedBounds,
        minVisibleWidth: MIN_WIDTH / 2,
        minVisibleHeight: MIN_HEIGHT / 2,
        displays
      }
    })
  }
  const startedAt = performance.now()
  await primeDesktopStartupHandshake(requests)
  logStartupMilestone('desktop-startup-handshake', {
    ops: requests.length,
    durationMs: Number((performance.now() - startedAt).toFixed(2))
  })
}

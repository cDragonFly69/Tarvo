import { clearPersistedFloatingTerminalPanelBounds } from './floating-terminal-panel-bounds'
import { persistFloatingTerminalPanelMaximized } from '../state/floating-terminal-panel-view-state'
import { clearPersistedFloatingTerminalTriggerPosition } from '../trigger/floating-terminal-trigger-position'

export const RESET_FLOATING_TERMINAL_PANEL_LAYOUT_EVENT =
  'tavro-reset-floating-terminal-panel-layout'

/** Drop the saved panel rect and launcher spot so mounted views adopt the defaults now. */
export function resetFloatingTerminalPanelLayout(): void {
  clearPersistedFloatingTerminalPanelBounds()
  clearPersistedFloatingTerminalTriggerPosition()
  persistFloatingTerminalPanelMaximized(false)
  window.dispatchEvent(new Event(RESET_FLOATING_TERMINAL_PANEL_LAYOUT_EVENT))
}

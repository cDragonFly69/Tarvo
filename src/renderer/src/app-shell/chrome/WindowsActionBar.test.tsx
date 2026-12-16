// @vitest-environment happy-dom
import { createRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MessageSquare } from 'lucide-react'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  WINDOWS_APP_ACTION_BAR_HEIGHT,
  WINDOWS_CAPTION_CONTROLS_WIDTH,
  WINDOWS_TITLEBAR_HEIGHT
} from '../../../../shared/app-lifecycle/windows/windows-titlebar-metrics'

vi.mock('./app-window-chrome', () => ({
  hasCustomTitleBar: true,
  hasWindowsNativeTitleBar: true,
  hasMacTrafficLights: false,
  shortcutPlatform: 'win32',
  supportsLinuxTilingWindowMode: false,
  WINDOW_CONTROLS_WIDTH: '0px',
  WINDOW_CONTROLS_HEIGHT: '0px',
  MAC_TRAFFIC_LIGHTS_WIDTH: '0px'
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) =>
    d ? d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? '')) : _k
}))

vi.mock('../../lib/keyboard/useShortcutLabel', () => ({
  useShortcutLabel: () => 'Ctrl+B'
}))

vi.mock('@/store/slices/ui/workspace-navigation-history', () => ({
  canGoBackWorktreeHistory: () => true,
  canGoForwardWorktreeHistory: () => true
}))

const mockState = {
  toggleSidebar: vi.fn(),
  goBackWorktree: vi.fn(),
  goForwardWorktree: vi.fn(),
  openModal: vi.fn(),
  updateSettings: vi.fn()
}

vi.mock('../../store/index', () => ({
  useAppStore: Object.assign(
    (selector: (state: typeof mockState) => unknown) => selector(mockState),
    {
      getState: () => mockState
    }
  )
}))

vi.mock('../../components/app-rail/app-rail-navigation', () => ({
  showWorkspaceListThen: () => false
}))

vi.mock('@/components/code-mode/code-project-session', async () => {
  const { create } = await import('zustand')
  type ModeState = { visible: boolean; openingFolder: boolean }
  const useCodeMode = create<ModeState>(() => ({ visible: false, openingFolder: false }))
  return {
    useCodeMode,
    toggleCodeMode: () => {
      useCodeMode.setState({ visible: !useCodeMode.getState().visible })
    }
  }
})

import { useCodeMode } from '@/components/code-mode/code-project-session'
import { ToolButton } from '@/components/code-mode/EditorTabs'
import { TitlebarLeftControls, type TitlebarLeftControlsLayout } from './TitlebarLeftControls'
import { WindowsTitleBar } from './WindowsTitleBar'

const popupMenu = vi.fn()

beforeEach(() => {
  mockState.toggleSidebar.mockClear()
  mockState.openModal.mockClear()
  mockState.updateSettings.mockClear()
  popupMenu.mockClear()
  useCodeMode.setState({ visible: false, openingFolder: false })
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { ui: { popupMenu } }
  })
})

afterEach(() => {
  cleanup()
})

function makeLayout(
  overrides: Partial<TitlebarLeftControlsLayout> = {}
): TitlebarLeftControlsLayout {
  return {
    showSidebar: true,
    isFullScreen: false,
    activeView: 'terminal',
    showTitlebarAppName: true,
    leftTitlebarChromeLayout: { isFloating: false, shouldMount: true },
    titlebarLeftControlsRef: createRef<HTMLDivElement>(),
    ...overrides
  }
}

function renderControls(
  layout: TitlebarLeftControlsLayout,
  codeSidebar?: Parameters<typeof TitlebarLeftControls>[0]['codeSidebar']
) {
  return render(
    <TooltipProvider>
      <TitlebarLeftControls layout={layout} codeSidebar={codeSidebar} />
    </TooltipProvider>
  )
}

describe('Windows 44px app action bar', () => {
  it('renders Tavro brand, mode slider and search in the sidebar top row without duplicating row-one controls', () => {
    const { container } = renderControls(makeLayout())
    const slot = container.querySelector('[data-windows-titlebar-brand-slot]')!
    const brand = slot.querySelector('[data-sidebar-brand-title]')!
    const slider = slot.querySelector('[data-code-mode-slider]')!
    const search = slot.querySelector<HTMLButtonElement>('[data-windows-brand-search]')!

    expect(brand.textContent).toBe('Tavro')
    expect(slider).not.toBeNull()
    expect(brand.compareDocumentPosition(slider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelector('.titlebar-traffic-light-pad')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Toggle sidebar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Go back' })).toBeNull()
    expect(container.querySelector('.titlebar-logo')).toBeNull()
    expect(search.classList.contains('[-webkit-app-region:no-drag]')).toBe(true)

    fireEvent.click(search)
    expect(mockState.openModal).toHaveBeenCalledWith('worktree-palette')
  })

  it('renders TCode brand and mode slider in the same slot/order for TCode mode with no search button', () => {
    useCodeMode.setState({ visible: true })
    const { container } = renderControls(makeLayout(), { onToggle: vi.fn(), disabled: false })
    const slot = container.querySelector('[data-windows-titlebar-brand-slot]')!
    const brand = slot.querySelector('[data-sidebar-brand-title]')!
    const slider = slot.querySelector('[data-code-mode-slider]')!

    expect(brand.textContent).toBe('TCode')
    expect(slider).not.toBeNull()
    expect(brand.compareDocumentPosition(slider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(slot.querySelector('[data-windows-brand-search]')).toBeNull()
  })

  it('keeps brand and mode slider visible at the left of the main area when the sidebar is collapsed', () => {
    const { container } = renderControls(
      makeLayout({
        leftTitlebarChromeLayout: { isFloating: true, shouldMount: true }
      })
    )
    const slot = container.querySelector('[data-windows-titlebar-brand-slot]')!
    expect(slot.className).toContain('w-max')
    expect(slot.querySelector('[data-sidebar-brand-title]')?.textContent).toBe('Tavro')
    expect(slot.querySelector('[data-code-mode-slider]')).not.toBeNull()
    expect(slot.querySelector('[data-windows-brand-search]')).toBeNull()
  })

  it('keeps every app action-bar button below the 34px titlebar and clear of the caption reserve', () => {
    const { container } = render(
      <TooltipProvider>
        <WindowsTitleBar />
        <TitlebarLeftControls layout={makeLayout()} />
      </TooltipProvider>
    )
    const titlebar = container.querySelector('[data-windows-titlebar]')!
    const captions = container.querySelector('[data-windows-titlebar-captions]')!
    const actionBar = container.querySelector('[data-windows-titlebar-brand-slot]')!
    const actionButtons = actionBar.querySelectorAll('button, [role="button"]')

    expect(actionButtons.length).toBeGreaterThan(0)
    expect(titlebar.contains(actionBar)).toBe(false)
    expect(captions.contains(actionBar)).toBe(false)
    for (const button of actionButtons) {
      expect(titlebar.contains(button)).toBe(false)
      expect(captions.contains(button)).toBe(false)
    }

    // Headless geometry: caption row [0, 34), action bar [34, 78); no shared vertical band.
    const captionZone = {
      top: 0,
      bottom: WINDOWS_TITLEBAR_HEIGHT,
      width: WINDOWS_CAPTION_CONTROLS_WIDTH
    }
    const actionBarZone = {
      top: WINDOWS_TITLEBAR_HEIGHT,
      bottom: WINDOWS_TITLEBAR_HEIGHT + WINDOWS_APP_ACTION_BAR_HEIGHT
    }
    const overlapsCaptionRow =
      actionBarZone.top < captionZone.bottom && actionBarZone.bottom > captionZone.top
    expect(captionZone.width).toBe(138)
    expect(captionZone.bottom).toBe(34)
    expect(actionBarZone.top).toBe(34)
    expect(actionBarZone.bottom - actionBarZone.top).toBe(44)
    expect(overlapsCaptionRow).toBe(false)
  })

  it('shows action labels for Windows TCode refresh and agent-conversation buttons only when requested', () => {
    const onClick = vi.fn()
    const { container } = render(
      <TooltipProvider>
        <ToolButton label="智能体会话" showLabel onClick={onClick}>
          <MessageSquare />
        </ToolButton>
        <ToolButton label="刷新" onClick={onClick}>
          <MessageSquare />
        </ToolButton>
      </TooltipProvider>
    )
    const buttons = screen.getAllByRole('button')
    expect(buttons[0].textContent).toContain('智能体会话')
    expect(buttons[0].getAttribute('aria-label')).toBe('智能体会话')
    expect(buttons[1].textContent).toBe('')
    expect(buttons[1].getAttribute('aria-label')).toBe('刷新')
    expect(container.querySelectorAll('button')).toHaveLength(2)
  })
})

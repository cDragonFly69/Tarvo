// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  WINDOWS_APP_ACTION_BAR_HEIGHT,
  WINDOWS_CAPTION_CONTROLS_WIDTH,
  WINDOWS_TITLEBAR_HEIGHT
} from '../../../../shared/app-lifecycle/windows/windows-titlebar-metrics'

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
  goForwardWorktree: vi.fn()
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
import { CODE_PROJECT_SIDEBAR_TOGGLE_EVENT } from '@/components/code-mode/code-project-sidebar-toggle'
import { WindowsTitleBar } from './WindowsTitleBar'
import { getTitlebarSidebarToggle } from './titlebar-sidebar-toggle-ref'

const popupMenu = vi.fn()

beforeEach(() => {
  popupMenu.mockClear()
  mockState.toggleSidebar.mockClear()
  mockState.goBackWorktree.mockClear()
  mockState.goForwardWorktree.mockClear()
  useCodeMode.setState({ visible: false, openingFolder: false })
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { ui: { popupMenu } }
  })
})

afterEach(() => {
  cleanup()
})

function renderTitleBar() {
  return render(
    <TooltipProvider>
      <WindowsTitleBar />
    </TooltipProvider>
  )
}

describe('WindowsTitleBar (win32 dedicated 34px row)', () => {
  it('renders the 34px titlebar with navigation/menu left, drag center, and system-caption reserve right', () => {
    const { container } = renderTitleBar()
    const bar = container.querySelector<HTMLElement>('[data-windows-titlebar]')!
    expect(bar.style.height).toBe('34px')
    expect(bar.getAttribute('data-windows-titlebar-height')).toBe('34')

    const left = container.querySelector('[data-windows-titlebar-left]')!
    const drag = container.querySelector('[data-windows-titlebar-drag]')!
    const captions = container.querySelector('[data-windows-titlebar-captions]')!
    expect(left.compareDocumentPosition(drag) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(drag.compareDocumentPosition(captions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const toggle = screen.getByRole('button', { name: 'Toggle sidebar' })
    const back = screen.getByRole('button', { name: 'Go back' })
    const forward = screen.getByRole('button', { name: 'Go forward' })
    expect(left.contains(toggle)).toBe(true)
    expect(left.contains(back)).toBe(true)
    expect(left.contains(forward)).toBe(true)

    for (const label of ['File', 'Edit', 'View', 'Help']) {
      expect(left.contains(screen.getByRole('button', { name: label }))).toBe(true)
    }

    fireEvent.click(screen.getByRole('button', { name: 'View' }))
    expect(popupMenu).toHaveBeenCalledWith('view')
    fireEvent.click(screen.getByRole('button', { name: 'File' }))
    expect(popupMenu).toHaveBeenCalledWith('file')
  })

  it('reserves env(titlebar-area-width) with a 138px fallback and keeps all app buttons out of the caption zone', () => {
    const { container } = renderTitleBar()
    const captions = container.querySelector<HTMLElement>('[data-windows-titlebar-captions]')!
    expect(captions.getAttribute('aria-hidden')).toBe('true')
    expect(captions.getAttribute('data-windows-caption-reserve')).toContain(
      'env(titlebar-area-width'
    )
    expect(captions.getAttribute('data-windows-caption-reserve')).toContain('138px')
    expect(captions.querySelectorAll('button, [role="button"]')).toHaveLength(0)

    const drag = container.querySelector<HTMLElement>('[data-windows-titlebar-drag]')!
    expect(drag.querySelectorAll('button, [role="button"]')).toHaveLength(0)
    expect(drag.classList.contains('windows-titlebar-drag')).toBe(true)
    const titlebarCss = readFileSync(
      resolve(process.cwd(), 'src/renderer/src/assets/main.css'),
      'utf8'
    )
    expect(titlebarCss).toMatch(/\.windows-titlebar-drag\s*\{[^}]*-webkit-app-region:\s*drag/)
    expect(titlebarCss).toMatch(/\.windows-titlebar-left\s*\{[^}]*-webkit-app-region:\s*no-drag/)
    expect(titlebarCss).toMatch(/\.windows-titlebar-captions\s*\{[^}]*env\(titlebar-area-width/)
    expect(titlebarCss).toMatch(
      /\.app-layout\[data-windows-native-titlebar\]\s*\{[^}]*--app-header-height:\s*44px/
    )

    const barButtons = container.querySelectorAll(
      '[data-windows-titlebar] button, [data-windows-titlebar] [role="button"]'
    )
    expect(barButtons.length).toBeGreaterThan(0)
    for (const button of barButtons) {
      expect(button.closest('[data-windows-titlebar-left]')).not.toBeNull()
    }

    // Headless geometry: row one is [0, 34); the app action bar starts at 34 and is 44px tall.
    const titlebarBottom = WINDOWS_TITLEBAR_HEIGHT
    const actionBarTop = WINDOWS_TITLEBAR_HEIGHT
    const actionBarBottom = actionBarTop + WINDOWS_APP_ACTION_BAR_HEIGHT
    expect(titlebarBottom).toBe(34)
    expect(actionBarTop).toBeGreaterThanOrEqual(titlebarBottom)
    expect(actionBarBottom - actionBarTop).toBe(44)
    expect(WINDOWS_CAPTION_CONTROLS_WIDTH).toBe(138)
  })

  it('registers its sidebar toggle for AppRail focus fallback and unregisters on unmount', () => {
    const { unmount } = renderTitleBar()
    const toggle = screen.getByRole('button', { name: 'Toggle sidebar' })
    expect(getTitlebarSidebarToggle()).toBe(toggle)
    unmount()
    expect(getTitlebarSidebarToggle()).toBeNull()
  })

  it('toggles the side panel and in TCode forwards the sidebar toggle to the code project', () => {
    renderTitleBar()
    fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    expect(mockState.toggleSidebar).toHaveBeenCalledTimes(1)

    useCodeMode.setState({ visible: true })
    const onCodeToggle = vi.fn()
    window.addEventListener(CODE_PROJECT_SIDEBAR_TOGGLE_EVENT, onCodeToggle)
    fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    expect(onCodeToggle).toHaveBeenCalledTimes(1)
    expect(mockState.toggleSidebar).toHaveBeenCalledTimes(1)
    window.removeEventListener(CODE_PROJECT_SIDEBAR_TOGGLE_EVENT, onCodeToggle)
  })
})

// @vitest-environment happy-dom
import { createRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TitlebarLeftControls, type TitlebarLeftControlsLayout } from './TitlebarLeftControls'

vi.mock('./app-window-chrome', () => ({
  hasCustomTitleBar: false,
  hasMacTrafficLights: true,
  hasWindowsNativeTitleBar: false
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) =>
    d ? d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? '')) : _k
}))

vi.mock('../../lib/keyboard/useShortcutLabel', () => ({
  useShortcutLabel: () => '⌘B'
}))

vi.mock('@/store/slices/ui/workspace-navigation-history', () => ({
  canGoBackWorktreeHistory: () => true,
  canGoForwardWorktreeHistory: () => true
}))

const mockState = {
  settings: { topBarStyle: 'compact' },
  toggleSidebar: vi.fn(),
  goBackWorktree: vi.fn(),
  goForwardWorktree: vi.fn()
}

vi.mock('../../store/index', () => ({
  useAppStore: Object.assign(
    (selector: (state: typeof mockState) => unknown) => selector(mockState),
    { getState: () => mockState }
  )
}))

vi.mock('../../components/app-rail/app-rail-navigation', () => ({
  showWorkspaceListThen: () => false
}))

vi.mock('./SidebarBrandTitle', () => ({
  SidebarBrandTitle: () => <div data-testid="brand-title" />
}))

vi.mock('@/components/code-mode/SidebarModeSlider', () => ({
  SidebarModeSlider: () => <div data-testid="mode-slider" />
}))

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

afterEach(() => {
  cleanup()
  mockState.settings.topBarStyle = 'compact'
})

describe('TitlebarLeftControls first row', () => {
  it.each([true, false])('centers both modes in the full row when floating=%s', (isFloating) => {
    const layout = makeLayout({ leftTitlebarChromeLayout: { isFloating, shouldMount: true } })
    for (const codeSidebar of [undefined, { onToggle: vi.fn(), disabled: false }]) {
      const { container, unmount } = renderControls(layout, codeSidebar)
      const row = container.querySelector('[data-titlebar-left-controls]')!
      expect(row.classList.contains('h-full')).toBe(true)
      expect(row.classList.contains('items-center')).toBe(true)
      expect(row.querySelector('.titlebar-traffic-light-pad')).not.toBeNull()
      expect(screen.getByTestId('mode-slider').parentElement).toBe(row)
      unmount()
    }
  })

  it('places mode switch after non-draggable history and sidebar controls', () => {
    mockState.settings.topBarStyle = 'tabs'
    const { container } = renderControls(makeLayout())
    const pad = container.querySelector('.titlebar-traffic-light-pad')
    const toggle = screen.getByRole('button', { name: 'Toggle sidebar' })
    const back = screen.getByRole('button', { name: 'Go back' })
    const forward = screen.getByRole('button', { name: 'Go forward' })

    expect(
      forward.compareDocumentPosition(screen.getByTestId('mode-slider')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    for (const control of [toggle, back, forward]) {
      expect(control.className).toContain('[-webkit-app-region:no-drag]')
    }
    expect(pad).not.toBeNull()
    expect(container.querySelector('[data-windows-brand-bar]')).toBeNull()
    expect(container.querySelector('[data-windows-brand-search]')).toBeNull()
    expect(screen.queryByTestId('brand-title')).toBeNull()
    expect(screen.getByTestId('mode-slider')).toBeTruthy()
    expect(pad?.parentElement?.contains(toggle)).toBe(true)
    expect(pad?.parentElement?.contains(back)).toBe(false)
    expect(toggle.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(back.compareDocumentPosition(forward) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('drops the traffic-light pad in compact fullscreen while keeping history navigation controls', () => {
    const { container } = renderControls(makeLayout({ isFullScreen: true }))
    expect(container.querySelector('.titlebar-traffic-light-pad')).toBeNull()
    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Go back' })).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Go forward' })).not.toBeNull()
  })

  it('keeps the switch accessible in code mode', () => {
    const onToggle = vi.fn()
    renderControls(makeLayout(), { onToggle, disabled: false })
    expect(screen.queryByTestId('brand-title')).toBeNull()
    expect(screen.getByTestId('mode-slider')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Go back' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Go forward' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    expect(onToggle).toHaveBeenCalledTimes(1)
  })
})

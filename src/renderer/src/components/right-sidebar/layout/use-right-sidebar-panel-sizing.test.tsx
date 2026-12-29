// @vitest-environment happy-dom
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import type { ActiveRightSidebarTab } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { RIGHT_SIDEBAR_DEFAULT_WIDTH } from './right-sidebar-width'
import { useRightSidebarPanelSizing } from './use-right-sidebar-panel-sizing'

function SizingHarness({
  activityBarSideWidth = 0
}: {
  activityBarSideWidth?: number
}): React.JSX.Element {
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const rightSidebarTab = useAppStore((s) => s.rightSidebarTab)
  const { containerRef, renderedRightSidebarWidth, onResizeStart, handleResetWidth } =
    useRightSidebarPanelSizing({
      rightSidebarOpen,
      activityBarSideWidth
    })

  return (
    <div
      ref={containerRef}
      data-testid="right-sidebar-container"
      data-tab={rightSidebarTab}
      data-width={String(renderedRightSidebarWidth)}
    >
      <div
        data-testid="resize-handle"
        onMouseDown={onResizeStart}
        onDoubleClick={handleResetWidth}
      />
    </div>
  )
}

const TAB_SEQUENCE: ActiveRightSidebarTab[] = [
  'bot-activity',
  'bot-connectors',
  'bot-chats',
  'explorer',
  'network',
  'checks',
  'pr-checks',
  'workspaces',
  'ports',
  'bot-automations',
  'source-control',
  'vault',
  'plugin:preview'
]

describe('useRightSidebarPanelSizing', () => {
  const initialAppState = useAppStore.getState()
  const initialCaptureState = usePluginViewCaptureStore.getState()

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 1440
    })
    useAppStore.setState({
      ...initialAppState,
      rightSidebarOpen: true,
      rightSidebarTab: 'bot-activity',
      rightSidebarEffectiveTab: 'bot-activity'
    })
    usePluginViewCaptureStore.setState({
      ...initialCaptureState,
      panelWidth: null
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    useAppStore.setState(initialAppState, true)
    usePluginViewCaptureStore.setState(initialCaptureState, true)
  })

  it('keeps the exact same default width across all right-sidebar tabs', () => {
    render(<SizingHarness />)
    const container = screen.getByTestId('right-sidebar-container')

    expect(useAppStore.getState().rightSidebarWidth).toBe(360)
    expect(RIGHT_SIDEBAR_DEFAULT_WIDTH).toBe(360)

    for (const tab of TAB_SEQUENCE) {
      act(() => {
        useAppStore.setState({ rightSidebarTab: tab, rightSidebarEffectiveTab: tab })
      })
      expect(container.dataset.tab).toBe(tab)
      expect(container.dataset.width).toBe(String(RIGHT_SIDEBAR_DEFAULT_WIDTH))
    }
  })

  it('preserves a manually dragged width (412px) across all tab switches', () => {
    render(<SizingHarness />)
    const container = screen.getByTestId('right-sidebar-container')
    const handle = screen.getByTestId('resize-handle')

    fireEvent.mouseDown(handle, { button: 0, clientX: 1000 })
    act(() => {
      fireEvent.mouseMove(window, { clientX: 948 })
      vi.runOnlyPendingTimers()
    })
    act(() => {
      fireEvent.mouseUp(window)
    })

    expect(useAppStore.getState().rightSidebarWidth).toBe(412)
    expect(container.dataset.width).toBe('412')

    for (const tab of TAB_SEQUENCE) {
      act(() => {
        useAppStore.setState({ rightSidebarTab: tab, rightSidebarEffectiveTab: tab })
      })
      expect(container.dataset.tab).toBe(tab)
      expect(container.dataset.width).toBe('412')
      expect(useAppStore.getState().rightSidebarWidth).toBe(412)
    }
  })

  it('resets back to the unified default width on double-click and stays fixed across tabs', () => {
    useAppStore.setState({ rightSidebarWidth: 468 })
    render(<SizingHarness />)
    const container = screen.getByTestId('right-sidebar-container')
    const handle = screen.getByTestId('resize-handle')

    expect(container.dataset.width).toBe('468')

    fireEvent.doubleClick(handle)

    expect(useAppStore.getState().rightSidebarWidth).toBe(RIGHT_SIDEBAR_DEFAULT_WIDTH)
    expect(container.dataset.width).toBe(String(RIGHT_SIDEBAR_DEFAULT_WIDTH))

    for (const tab of TAB_SEQUENCE) {
      act(() => {
        useAppStore.setState({ rightSidebarTab: tab, rightSidebarEffectiveTab: tab })
      })
      expect(container.dataset.width).toBe(String(RIGHT_SIDEBAR_DEFAULT_WIDTH))
    }
  })

  it('allows plugin captureWidth to override rendered width without mutating store width', () => {
    render(<SizingHarness />)
    const container = screen.getByTestId('right-sidebar-container')

    act(() => {
      usePluginViewCaptureStore.setState({ panelWidth: 500 })
    })

    expect(container.dataset.width).toBe('500')
    expect(useAppStore.getState().rightSidebarWidth).toBe(RIGHT_SIDEBAR_DEFAULT_WIDTH)
  })
})

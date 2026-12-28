// @vitest-environment happy-dom
import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  RIGHT_SIDEBAR_COLLAPSE_THRESHOLD,
  RIGHT_SIDEBAR_DEFAULT_WIDTH,
  RIGHT_SIDEBAR_EXPAND_THRESHOLD,
  RIGHT_SIDEBAR_MIN_WIDTH
} from '@/components/right-sidebar/layout/right-sidebar-width'
import { resolveSidebarResizeStep, useSidebarResize } from './useSidebarResize'

type HarnessProps = {
  initialOpen?: boolean
  initialWidth?: number
  minWidth?: number
  maxWidth?: number
  deltaSign?: 1 | -1
  seamless?: boolean
  preserveWidthOnCollapsedExpand?: boolean
  onPersistWidth?: (width: number) => void
  onOpenChange?: (open: boolean) => void
}

function ResizeHarness({
  initialOpen = true,
  initialWidth = 360,
  minWidth = RIGHT_SIDEBAR_MIN_WIDTH,
  maxWidth = 720,
  deltaSign = -1,
  seamless = true,
  preserveWidthOnCollapsedExpand = true,
  onPersistWidth,
  onOpenChange
}: HarnessProps): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(initialOpen)
  const [width, setWidth] = useState(initialWidth)

  const handleSetWidth = (next: number): void => {
    setWidth(next)
    onPersistWidth?.(next)
  }

  const handleCollapse = (): void => {
    setIsOpen(false)
    onOpenChange?.(false)
  }

  const handleExpand = (): void => {
    setIsOpen(true)
    onOpenChange?.(true)
  }

  const { containerRef, isResizing, isSnapTransitioning, onResizeStart } =
    useSidebarResize<HTMLDivElement>({
      isOpen,
      width,
      minWidth,
      maxWidth,
      deltaSign,
      setWidth: handleSetWidth,
      collapseThreshold: RIGHT_SIDEBAR_COLLAPSE_THRESHOLD,
      expandThreshold: seamless ? RIGHT_SIDEBAR_EXPAND_THRESHOLD : undefined,
      onCollapse: handleCollapse,
      onExpand: seamless ? handleExpand : undefined,
      preserveWidthOnCollapsedExpand
    })

  return (
    <div>
      {!isOpen && <div data-testid="collapsed-edge" onMouseDown={onResizeStart} />}
      <div
        ref={containerRef}
        data-testid="sidebar-container"
        data-open={String(isOpen)}
        data-width={String(width)}
        data-resizing={String(isResizing)}
        data-snapping={String(isSnapTransitioning)}
      >
        {isOpen && (
          <div
            data-testid="resize-handle"
            onMouseDown={onResizeStart}
            onDoubleClick={() => handleSetWidth(RIGHT_SIDEBAR_DEFAULT_WIDTH)}
          />
        )}
      </div>
    </div>
  )
}

function flushAnimationFrames(): void {
  vi.runOnlyPendingTimers()
}

describe('resolveSidebarResizeStep', () => {
  it('clamps expanded widths within [minWidth, maxWidth] and holds minWidth in [half, minWidth)', () => {
    const base = {
      isCurrentlyOpen: true,
      minWidth: 300,
      maxWidth: 720,
      collapseThreshold: 150,
      expandThreshold: 162,
      supportsSeamlessReexpand: true
    }

    expect(resolveSidebarResizeStep({ ...base, rawWidth: 420 })).toEqual({
      nextOpen: true,
      nextWidth: 420,
      terminateDrag: false
    })
    expect(resolveSidebarResizeStep({ ...base, rawWidth: 900 })).toEqual({
      nextOpen: true,
      nextWidth: 720,
      terminateDrag: false
    })
    expect(resolveSidebarResizeStep({ ...base, rawWidth: 220 })).toEqual({
      nextOpen: true,
      nextWidth: 300,
      terminateDrag: false
    })
    expect(resolveSidebarResizeStep({ ...base, rawWidth: 150 })).toEqual({
      nextOpen: true,
      nextWidth: 300,
      terminateDrag: false
    })
  })

  it('auto-collapses below halfway, respects hysteresis deadband, and re-expands at expandThreshold', () => {
    const base = {
      minWidth: 300,
      maxWidth: 720,
      collapseThreshold: 150,
      expandThreshold: 162,
      supportsSeamlessReexpand: true
    }

    expect(resolveSidebarResizeStep({ ...base, isCurrentlyOpen: true, rawWidth: 149 })).toEqual({
      nextOpen: false,
      nextWidth: 0,
      terminateDrag: false
    })

    // Inside hysteresis band [150, 162): stays collapsed without jitter.
    expect(resolveSidebarResizeStep({ ...base, isCurrentlyOpen: false, rawWidth: 156 })).toEqual({
      nextOpen: false,
      nextWidth: 0,
      terminateDrag: false
    })

    // Crosses expandThreshold: immediately restores expanded state.
    expect(resolveSidebarResizeStep({ ...base, isCurrentlyOpen: false, rawWidth: 162 })).toEqual({
      nextOpen: true,
      nextWidth: 300,
      terminateDrag: false
    })
  })

  it('terminates drag immediately in legacy mode without seamless re-expand', () => {
    expect(
      resolveSidebarResizeStep({
        rawWidth: 120,
        isCurrentlyOpen: true,
        minWidth: 300,
        maxWidth: 720,
        collapseThreshold: 150,
        supportsSeamlessReexpand: false
      })
    ).toEqual({
      nextOpen: false,
      nextWidth: 0,
      terminateDrag: true
    })
  })
})

describe('useSidebarResize 4-stage unified drag gesture', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      return window.setTimeout(() => cb(performance.now()), 16)
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      window.clearTimeout(id)
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.useRealTimers()
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  })

  it('Stage 1: clamps normal resize between minWidth and maxWidth and locks cursor/selection during drag', () => {
    const onPersistWidth = vi.fn()
    render(<ResizeHarness initialOpen initialWidth={360} onPersistWidth={onPersistWidth} />)
    const container = screen.getByTestId('sidebar-container')
    const handle = screen.getByTestId('resize-handle')

    fireEvent.mouseDown(handle, { button: 0, clientX: 600 })
    expect(document.body.style.cursor).toBe('col-resize')
    expect(document.body.style.userSelect).toBe('none')

    // Drag left 500px -> rawWidth = 860 -> clamped to maxWidth 720.
    act(() => {
      fireEvent.mouseMove(window, { clientX: 100 })
      flushAnimationFrames()
    })
    expect(container.style.width).toBe('720px')

    // Drag right to rawWidth = 220 (in [150, 300)) -> clamped to minWidth 300.
    act(() => {
      fireEvent.mouseMove(window, { clientX: 740 })
      flushAnimationFrames()
    })
    expect(container.style.width).toBe('300px')
    expect(container.dataset.open).toBe('true')

    // Release in [minWidth * 0.5, minWidth) -> stays open at minWidth 300.
    act(() => {
      fireEvent.mouseUp(window)
    })
    expect(container.dataset.open).toBe('true')
    expect(container.dataset.width).toBe('300')
    expect(onPersistWidth).toHaveBeenCalledWith(300)
    expect(document.body.style.cursor).toBe('')
    expect(document.body.style.userSelect).toBe('')
  })

  it('Stage 2: auto-collapses past halfway without overwriting persisted width on release', () => {
    const onPersistWidth = vi.fn()
    render(<ResizeHarness initialOpen initialWidth={420} onPersistWidth={onPersistWidth} />)
    const container = screen.getByTestId('sidebar-container')
    const handle = screen.getByTestId('resize-handle')

    // startWidth = 420, startX = 500. Move to 780 -> delta = -280 -> rawWidth = 140 < 150.
    fireEvent.mouseDown(handle, { button: 0, clientX: 500 })
    act(() => {
      fireEvent.mouseMove(window, { clientX: 780 })
    })

    expect(container.dataset.open).toBe('false')
    expect(container.dataset.resizing).toBe('true')
    expect(container.style.width).toBe('0px')

    act(() => {
      fireEvent.mouseUp(window)
    })

    expect(container.dataset.open).toBe('false')
    expect(container.dataset.resizing).toBe('false')
    expect(container.dataset.width).toBe('420')
    expect(onPersistWidth).not.toHaveBeenCalled()
  })

  it('Stage 3: pulling back before release restores expanded state in the same gesture', () => {
    const onPersistWidth = vi.fn()
    render(<ResizeHarness initialOpen initialWidth={360} onPersistWidth={onPersistWidth} />)
    const container = screen.getByTestId('sidebar-container')
    const handle = screen.getByTestId('resize-handle')

    // startWidth = 360, startX = 500.
    fireEvent.mouseDown(handle, { button: 0, clientX: 500 })

    // Drag right -> rawWidth = 120 (< 150) -> auto-collapse mid-gesture.
    act(() => {
      fireEvent.mouseMove(window, { clientX: 740 })
    })
    expect(container.dataset.open).toBe('false')
    expect(container.style.width).toBe('0px')

    // Pull back slightly into hysteresis deadband: rawWidth = 155 (< 162) -> stays collapsed.
    act(() => {
      fireEvent.mouseMove(window, { clientX: 705 })
    })
    expect(container.dataset.open).toBe('false')

    // Pull back past expandThreshold: rawWidth = 170 (>= 162) -> immediately re-expands!
    act(() => {
      fireEvent.mouseMove(window, { clientX: 690 })
    })
    expect(container.dataset.open).toBe('true')
    expect(container.style.width).toBe('300px')

    // Keep dragging left in the same gesture to 440px and release.
    act(() => {
      fireEvent.mouseMove(window, { clientX: 420 })
      flushAnimationFrames()
    })
    expect(container.style.width).toBe('440px')

    act(() => {
      fireEvent.mouseUp(window)
    })
    expect(container.dataset.open).toBe('true')
    expect(container.dataset.width).toBe('440')
    expect(onPersistWidth).toHaveBeenCalledWith(440)
  })

  it('Stage 4: collapsed edge drag expands past halfway, preserves saved width below minWidth, and persists above minWidth', () => {
    const onPersistWidth = vi.fn()
    render(<ResizeHarness initialOpen={false} initialWidth={420} onPersistWidth={onPersistWidth} />)
    const container = screen.getByTestId('sidebar-container')

    // 4a: Drag left 100px (< 162) and release -> stays collapsed, saved width untouched.
    fireEvent.mouseDown(screen.getByTestId('collapsed-edge'), { button: 0, clientX: 1000 })
    act(() => {
      fireEvent.mouseMove(window, { clientX: 900 })
      fireEvent.mouseUp(window)
    })
    expect(container.dataset.open).toBe('false')
    expect(container.dataset.width).toBe('420')
    expect(onPersistWidth).not.toHaveBeenCalled()

    // 4b: Drag left 200px (>= 162, <= 300) -> expands immediately, then push back right to 120px -> collapses again.
    fireEvent.mouseDown(screen.getByTestId('collapsed-edge'), { button: 0, clientX: 1000 })
    act(() => {
      fireEvent.mouseMove(window, { clientX: 800 })
    })
    expect(container.dataset.open).toBe('true')
    expect(container.style.width).toBe('300px')

    act(() => {
      fireEvent.mouseMove(window, { clientX: 880 })
    })
    expect(container.dataset.open).toBe('false')
    expect(container.style.width).toBe('0px')

    act(() => {
      fireEvent.mouseUp(window)
    })
    expect(container.dataset.open).toBe('false')
    expect(onPersistWidth).not.toHaveBeenCalled()

    // 4c: Drag left 220px (>= 162, <= 300) and release -> stays open, restores saved 420 without overwriting.
    fireEvent.mouseDown(screen.getByTestId('collapsed-edge'), { button: 0, clientX: 1000 })
    act(() => {
      fireEvent.mouseMove(window, { clientX: 780 })
      fireEvent.mouseUp(window)
    })
    expect(container.dataset.open).toBe('true')
    expect(container.dataset.width).toBe('420')
    expect(container.style.width).toBe('420px')
    expect(onPersistWidth).not.toHaveBeenCalled()
  })

  it('Stage 4d: collapsed edge drag exceeding minWidth updates persisted width', () => {
    const onPersistWidth = vi.fn()
    render(<ResizeHarness initialOpen={false} initialWidth={420} onPersistWidth={onPersistWidth} />)
    const container = screen.getByTestId('sidebar-container')

    fireEvent.mouseDown(screen.getByTestId('collapsed-edge'), { button: 0, clientX: 1000 })
    act(() => {
      fireEvent.mouseMove(window, { clientX: 620 })
      flushAnimationFrames()
    })
    expect(container.dataset.open).toBe('true')
    expect(container.style.width).toBe('380px')

    act(() => {
      fireEvent.mouseUp(window)
    })
    expect(container.dataset.open).toBe('true')
    expect(container.dataset.width).toBe('380')
    expect(onPersistWidth).toHaveBeenCalledWith(380)
  })

  it('supports double-click reset to default width without drag side effects', () => {
    const onPersistWidth = vi.fn()
    render(<ResizeHarness initialOpen initialWidth={480} onPersistWidth={onPersistWidth} />)
    const container = screen.getByTestId('sidebar-container')
    const handle = screen.getByTestId('resize-handle')

    fireEvent.mouseDown(handle, { button: 0, clientX: 500 })
    fireEvent.mouseUp(window)
    fireEvent.doubleClick(handle)

    expect(container.dataset.width).toBe(String(RIGHT_SIDEBAR_DEFAULT_WIDTH))
    expect(onPersistWidth).toHaveBeenCalledTimes(1)
    expect(onPersistWidth).toHaveBeenCalledWith(RIGHT_SIDEBAR_DEFAULT_WIDTH)
  })

  it('preserves legacy left-sidebar behavior when onExpand is omitted', () => {
    const onOpenChange = vi.fn()
    render(
      <ResizeHarness
        initialOpen
        initialWidth={300}
        deltaSign={1}
        seamless={false}
        onOpenChange={onOpenChange}
      />
    )
    const container = screen.getByTestId('sidebar-container')
    const handle = screen.getByTestId('resize-handle')

    fireEvent.mouseDown(handle, { button: 0, clientX: 300 })
    act(() => {
      fireEvent.mouseMove(window, { clientX: 100 })
    })

    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(container.dataset.resizing).toBe('false')
    expect(document.body.style.cursor).toBe('')
  })
})

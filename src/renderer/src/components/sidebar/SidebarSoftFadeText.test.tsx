// @vitest-environment happy-dom

import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { SidebarSoftFadeText } from './SidebarSoftFadeText'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function stubHorizontalMetrics(element: HTMLElement, clientWidth: number, scrollWidth: number) {
  Object.defineProperty(element, 'clientWidth', { configurable: true, get: () => clientWidth })
  Object.defineProperty(element, 'scrollWidth', { configurable: true, get: () => scrollWidth })
}

function stubResizeObserver() {
  let observerCallback: ResizeObserverCallback | null = null
  const disconnect = vi.fn()
  class MockResizeObserver {
    constructor(cb: ResizeObserverCallback) {
      observerCallback = cb
    }
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = disconnect
  }
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
  return {
    triggerResize: () => {
      act(() => {
        observerCallback?.([], {} as ResizeObserver)
      })
    },
    disconnect
  }
}

describe('SidebarSoftFadeText', () => {
  it('applies soft fade without ellipsis when title overflows and skips fade for short titles', () => {
    const { triggerResize, disconnect } = stubResizeObserver()

    const longTitle = '这是一个非常长的左侧边栏会话标题用于在窄侧边栏中验证右侧柔和渐隐淡出效果'
    const shortTitle = 'Codex Chat'

    const { container, rerender, unmount } = render(
      <SidebarSoftFadeText contentKey={longTitle} title={longTitle} data-testid="sidebar-title">
        {longTitle}
      </SidebarSoftFadeText>
    )

    const span = container.querySelector('span') as HTMLSpanElement
    expect(span).not.toBeNull()
    expect(span.getAttribute('title')).toBe(longTitle)
    expect(span.classList.contains('truncate')).toBe(false)
    expect(span.classList.contains('block')).toBe(true)
    expect(span.classList.contains('min-w-0')).toBe(true)
    expect(span.classList.contains('overflow-hidden')).toBe(true)
    expect(span.classList.contains('whitespace-nowrap')).toBe(true)

    // Overflowing title gets sidebar-title-fade
    stubHorizontalMetrics(span, 160, 320)
    triggerResize()
    expect(span.classList.contains('sidebar-title-fade')).toBe(true)
    expect(span.getAttribute('data-sidebar-title-fade')).toBe('true')

    // Short non-overflowing title does not get faded
    stubHorizontalMetrics(span, 160, 72)
    rerender(
      <SidebarSoftFadeText contentKey={shortTitle} title={shortTitle} data-testid="sidebar-title">
        {shortTitle}
      </SidebarSoftFadeText>
    )
    expect(span.classList.contains('sidebar-title-fade')).toBe(false)
    expect(span.getAttribute('data-sidebar-title-fade')).toBeNull()

    unmount()
    expect(disconnect).toHaveBeenCalled()
  })

  it('activates soft fade when row hover narrows a medium title and restores full text after unhover', () => {
    const { triggerResize } = stubResizeObserver()
    const mediumTitle = 'Refactor sidebar hover fade'

    const { container } = render(
      <div className="compact-agent-row" data-sidebar-fade-group="">
        <SidebarSoftFadeText contentKey={`${mediumTitle}:0`} title={mediumTitle}>
          {mediumTitle}
        </SidebarSoftFadeText>
      </div>
    )

    const span = container.querySelector('span') as HTMLSpanElement
    // Resting state: fits beside timestamp without overflowing
    stubHorizontalMetrics(span, 168, 152)
    triggerResize()
    expect(span.classList.contains('sidebar-title-fade')).toBe(false)
    expect(span.getAttribute('data-sidebar-title-fade')).toBeNull()

    // Hover state: revealed quick action buttons narrow the title container
    stubHorizontalMetrics(span, 124, 152)
    triggerResize()
    expect(span.classList.contains('sidebar-title-fade')).toBe(true)
    expect(span.getAttribute('data-sidebar-title-fade')).toBe('true')

    // Unhover: width returns to resting size, removing the fade
    stubHorizontalMetrics(span, 168, 152)
    triggerResize()
    expect(span.classList.contains('sidebar-title-fade')).toBe(false)
    expect(span.getAttribute('data-sidebar-title-fade')).toBeNull()
  })

  it('re-measures overflow when contentKey toggles trailing status or badge visibility', () => {
    stubResizeObserver()
    const baseTitle = 'Build pipeline'

    const { container, rerender } = render(
      <SidebarSoftFadeText contentKey={`${baseTitle}:0`}>{baseTitle}</SidebarSoftFadeText>
    )
    const span = container.querySelector('span') as HTMLSpanElement
    stubHorizontalMetrics(span, 140, 110)

    // Trailing status appears without container resize
    stubHorizontalMetrics(span, 140, 210)
    rerender(
      <SidebarSoftFadeText contentKey={`${baseTitle}:1`}>
        {baseTitle} - Running tests
      </SidebarSoftFadeText>
    )
    expect(span.classList.contains('sidebar-title-fade')).toBe(true)
    expect(span.getAttribute('data-sidebar-title-fade')).toBe('true')
  })

  it('does not trigger extra setOverflowing state updates when unmounting an overflowing title', () => {
    const { triggerResize, disconnect } = stubResizeObserver()
    const realUseState = React.useState
    const trackedSetters: ReturnType<typeof vi.fn>[] = []
    vi.spyOn(React, 'useState').mockImplementation((initial?: unknown) => {
      const [state, setState] = realUseState(initial)
      const wrapped = vi.fn(setState)
      trackedSetters.push(wrapped)
      return [state, wrapped]
    })

    const { container, unmount } = render(
      <SidebarSoftFadeText contentKey="overflow-unmount">
        Very long sidebar title that overflows before unmount
      </SidebarSoftFadeText>
    )
    const span = container.querySelector('span') as HTMLSpanElement
    stubHorizontalMetrics(span, 120, 260)
    triggerResize()
    expect(span.classList.contains('sidebar-title-fade')).toBe(true)

    for (const setter of trackedSetters) {
      setter.mockClear()
    }
    unmount()
    expect(disconnect).toHaveBeenCalled()
    for (const setter of trackedSetters) {
      expect(setter).not.toHaveBeenCalled()
    }
  })

  it('re-measures overflow once document.fonts finishes loading', async () => {
    stubResizeObserver()
    let resolveFonts!: () => void
    const ready = new Promise<void>((resolve) => {
      resolveFonts = resolve
    })
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts')
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { status: 'loading', ready }
    })

    try {
      const { container } = render(
        <SidebarSoftFadeText contentKey="webfont-title">
          修复 Codex 客户端限制导致侧边栏标题过长时柔和渐隐
        </SidebarSoftFadeText>
      )
      const span = container.querySelector('span') as HTMLSpanElement
      stubHorizontalMetrics(span, 160, 150)
      expect(span.classList.contains('sidebar-title-fade')).toBe(false)

      // Webfont finishes loading and renders slightly wider than container
      stubHorizontalMetrics(span, 160, 198)
      await act(async () => {
        resolveFonts()
        await ready
      })
      expect(span.classList.contains('sidebar-title-fade')).toBe(true)
      expect(span.getAttribute('data-sidebar-title-fade')).toBe('true')
    } finally {
      if (originalFonts) {
        Object.defineProperty(document, 'fonts', originalFonts)
      } else {
        delete (document as unknown as Record<string, unknown>).fonts
      }
    }
  })

  it('defines distinct resting and hover multi-stop alpha fade masks in main.css', () => {
    const mainCssPath = path.resolve(__dirname, '../../assets/main.css')
    const css = fs.readFileSync(mainCssPath, 'utf8')
    expect(css).toContain('rgba(0, 0, 0, 1) calc(100% - 36px)')
    expect(css).toContain('rgba(0, 0, 0, 0.72) calc(100% - 26px)')
    expect(css).toContain('rgba(0, 0, 0, 0.35) calc(100% - 16px)')
    expect(css).toContain('rgba(0, 0, 0, 0.1) calc(100% - 7px)')
    expect(css).toContain('rgba(0, 0, 0, 1) calc(100% - 48px)')
    expect(css).toContain('rgba(0, 0, 0, 0.72) calc(100% - 35px)')
    expect(css).toContain('rgba(0, 0, 0, 0.36) calc(100% - 21px)')
    expect(css).toContain('rgba(0, 0, 0, 0.11) calc(100% - 9px)')
    expect(css).toContain('[data-sidebar-fade-group]')
    expect(css).toContain(":has([data-quick-actions-open='true'])")
  })
})

describe('AgentIcon grok', () => {
  it('renders unified currentColor SVG icon for grok', () => {
    const { container } = render(<AgentIcon agent="grok" size={16} />)
    const svg = container.querySelector('svg[data-agent-icon="grok"]')
    expect(svg).not.toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(svg?.getAttribute('fill')).toBe('currentColor')
    expect(svg?.getAttribute('width')).toBe('16')
    expect(svg?.getAttribute('height')).toBe('16')
  })
})

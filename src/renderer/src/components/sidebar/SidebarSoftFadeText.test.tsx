// @vitest-environment happy-dom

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

describe('SidebarSoftFadeText', () => {
  it('applies soft fade without ellipsis when title overflows and skips fade for short titles', () => {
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
    expect(span.classList.contains('overflow-hidden')).toBe(true)
    expect(span.classList.contains('whitespace-nowrap')).toBe(true)

    // Overflowing title gets sidebar-title-fade
    stubHorizontalMetrics(span, 160, 320)
    act(() => {
      observerCallback?.([], {} as ResizeObserver)
    })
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

// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeCircleLoader } from './ClaudeCircleLoader'
import { CLAUDE_CIRCLE_LOADER_DWELL_MS } from './claude-circle-loader-rotation'
import { CLAUDE_CIRCLE_LOADER_IDS } from './claude-circle-loaders'
import { NativeChatThinkingGlyph, ThinkingVisibleContext } from './NativeChatThinkingGlyph'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const shownLoader = (root: ParentNode) =>
  root.querySelector('[data-claude-circle-loader]')?.getAttribute('data-claude-circle-loader')

const liveGlyph = <NativeChatThinkingGlyph style="claude" live sparkleClassName="size-4.5" />

describe('Claude circle loader rotation', () => {
  it('plays all 24 figures before repeating one', () => {
    vi.useFakeTimers()
    const { container } = render(liveGlyph)
    const first = shownLoader(container)
    const played = new Set([first])
    for (let step = 1; step < 24; step++) {
      act(() => void vi.advanceTimersByTime(CLAUDE_CIRCLE_LOADER_DWELL_MS))
      played.add(shownLoader(container))
    }
    expect(played.size).toBe(24)
    act(() => void vi.advanceTimersByTime(CLAUDE_CIRCLE_LOADER_DWELL_MS))
    expect(shownLoader(container)).toBe(first)
  })

  it('reaches all 24 figures through activities too short for a tick', () => {
    const played = new Set<string | null | undefined>()
    for (let step = 0; step < 24; step++) {
      const { container, unmount } = render(liveGlyph)
      played.add(shownLoader(container))
      unmount()
    }
    expect(played.size).toBe(24)
  })
})

describe('ClaudeCircleLoader DOM & wiring invariants', () => {
  it('assigns globally unique SVG internal IDs when rendering all 24 loaders twice simultaneously', () => {
    const { container } = render(
      <div>
        {CLAUDE_CIRCLE_LOADER_IDS.map((id) => (
          <div key={id}>
            <ClaudeCircleLoader loader={id} size={64} />
            <ClaudeCircleLoader loader={id} size={20} />
          </div>
        ))}
      </div>
    )

    const svgs = container.querySelectorAll('[data-claude-circle-loader]')
    expect(svgs).toHaveLength(48)

    const idElements = Array.from(container.querySelectorAll('[id]'))
    const ids = idElements.map((el) => el.getAttribute('id'))
    expect(ids.length).toBeGreaterThan(20)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('sets data-paused="true" when ThinkingVisibleContext or window visibility is hidden', () => {
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    try {
      const { container, rerender } = render(
        <ThinkingVisibleContext value={false}>
          <NativeChatThinkingGlyph style="claude" live sparkleClassName="size-4.5" />
        </ThinkingVisibleContext>
      )
      const paused = () =>
        container.querySelector('[data-claude-circle-loader]')!.getAttribute('data-paused')
      expect(paused()).toBe('true')

      rerender(
        <ThinkingVisibleContext value={true}>
          <NativeChatThinkingGlyph style="claude" live sparkleClassName="size-4.5" />
        </ThinkingVisibleContext>
      )
      expect(paused()).toBeNull()

      act(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: 'hidden'
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(paused()).toBe('true')

      act(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: 'visible'
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(paused()).toBeNull()
    } finally {
      if (visibility) {
        Object.defineProperty(document, 'visibilityState', visibility)
      } else {
        Reflect.deleteProperty(document, 'visibilityState')
      }
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })

  it('renders StillThinkingIcon with zero circle loader animations when live is false', () => {
    const { container } = render(
      <NativeChatThinkingGlyph style="claude" live={false} sparkleClassName="size-4.5" />
    )
    expect(container.querySelector('[data-thinking-still="claude"]')).not.toBeNull()
    expect(container.querySelector('[data-claude-circle-loader]')).toBeNull()
  })

  it('registers with IntersectionObserver via observeOffscreenAnimation and toggles data-animation-offscreen', () => {
    type OnIntersection = (entries: { target: Element; isIntersecting: boolean }[]) => void
    let ioCallback!: OnIntersection
    const observed = new Set<Element>()
    const disconnectSpy = vi.fn()
    class MockIO {
      constructor(cb: OnIntersection) {
        ioCallback = cb
      }
      observe(el: Element) {
        observed.add(el)
      }
      unobserve(el: Element) {
        observed.delete(el)
      }
      disconnect() {
        disconnectSpy()
      }
    }
    vi.stubGlobal('IntersectionObserver', MockIO)
    try {
      const { container, unmount } = render(<ClaudeCircleLoader loader="moire" />)
      const svg = container.querySelector('[data-claude-circle-loader="moire"]')
      expect(svg).not.toBeNull()
      expect(observed.has(svg!)).toBe(true)
      expect(svg!.hasAttribute('data-animation-offscreen')).toBe(false)

      ioCallback([{ target: svg!, isIntersecting: false }])
      expect(svg!.hasAttribute('data-animation-offscreen')).toBe(true)

      ioCallback([{ target: svg!, isIntersecting: true }])
      expect(svg!.hasAttribute('data-animation-offscreen')).toBe(false)

      unmount()
      expect(observed.size).toBe(0)
      expect(disconnectSpy).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeCircleLoader } from './ClaudeCircleLoader'
import {
  CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY,
  claudeCircleLoaderActivity
} from './claude-circle-loaders'
import { CLAUDE_CIRCLE_LOADER_SPECS } from './claude-circle-loaders-geometry'
import { resolveNativeChatToolRunLook } from './native-chat-activity-phase'
import { NativeChatThinkingGlyph, ThinkingVisibleContext } from './NativeChatThinkingGlyph'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const figures = Object.values(CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY).flat()

const activityOf = (name: string, input: Record<string, unknown>) =>
  claudeCircleLoaderActivity(
    resolveNativeChatToolRunLook([
      { type: 'tool-call', callId: 'call', name, state: 'running', input }
    ])
  )

describe('Claude activity figures', () => {
  it('gives each of the 24 figures exactly one activity', () => {
    expect(figures.toSorted()).toEqual(Object.keys(CLAUDE_CIRCLE_LOADER_SPECS).toSorted())
    expect(figures).toHaveLength(24)
  })

  it.each([
    ['cd /repo && git status --short', 'versionControl'],
    ['cat a.ts | grep -n foo | head -5', 'read'],
    ['rg -n "test|build" src', 'search'],
    ['ls -la; pwd', 'list'],
    ['export A=1 PATH=/x:$PATH; timeout 900 pnpm test a.test.ts 2>&1 | tail -5', 'test'],
    ['./node_modules/.bin/vitest run a.test.ts', 'test'],
    ['cat log && pnpm tc:web', 'check'],
    ['pnpm run build:desktop', 'build'],
    ['pnpm install --frozen-lockfile', 'install'],
    ['curl -sSL https://example.com -o x', 'web'],
    ["python3 - <<'E'\ngit status\npnpm test\nE", 'run'],
    ['git commit -m "fix: pnpm install; pnpm test"', 'versionControl'],
    ['ssh host uptime', 'service'],
    ['until [ -e done ]; do sleep 2; done', 'wait'],
    ['', 'run']
  ])('reads the purpose of %j as %s', (command, activity) => {
    expect(activityOf('Bash', { command })).toBe(activity)
  })

  it('separates file tools that share one phase', () => {
    expect(activityOf('Read', { file_path: 'a.ts' })).toBe('read')
    expect(activityOf('Read', { file_path: 'shot.PNG' })).toBe('view')
    expect(activityOf('Edit', { file_path: 'a.ts' })).toBe('edit')
    expect(activityOf('Write', { file_path: 'a.ts' })).toBe('write')
  })
})

describe('ClaudeCircleLoader DOM & wiring invariants', () => {
  it('assigns globally unique SVG internal IDs when rendering all 24 loaders twice simultaneously', () => {
    const { container } = render(
      <div>
        {figures.map((id) => (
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

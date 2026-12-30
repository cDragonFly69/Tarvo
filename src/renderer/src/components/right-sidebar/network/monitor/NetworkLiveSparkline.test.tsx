// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NetworkLiveSparkline, NetworkLiveSparklineProvider } from './NetworkLiveSparkline'
import { NetworkTrafficSeriesStore } from './network-traffic-series'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('NetworkLiveSparkline reduced-motion updates', () => {
  it('immediately redraws new traffic samples under prefers-reduced-motion without scheduling rAF', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame')
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          onchange: null,
          dispatchEvent: vi.fn()
        }) as unknown as MediaQueryList
    )

    const store = new NetworkTrafficSeriesStore()
    const now = Date.now()
    store.recordRate('agent:codex', 0, now - 4_000)

    const { container } = render(
      <NetworkLiveSparklineProvider store={store} visible>
        <NetworkLiveSparkline seriesId="agent:codex" label="Codex activity" />
      </NetworkLiveSparklineProvider>
    )

    const root = container.querySelector('[data-network-sparkline]') as HTMLElement
    const path = container.querySelector('[data-network-sparkline] path') as SVGPathElement
    expect(root).not.toBeNull()
    const initialPath = path.getAttribute('d') ?? ''
    expect(root.title).toContain('0 B/s')

    // Push a fresh sample and notify while reduced-motion is active.
    act(() => {
      store.recordRate('agent:codex', 25 * 1024, Date.now())
      store.notify()
    })

    const updatedPath = path.getAttribute('d') ?? ''
    expect(updatedPath).not.toBe(initialPath)
    expect(root.title).toContain('25 KB/s')
    expect(rafSpy).not.toHaveBeenCalled()
  })
})

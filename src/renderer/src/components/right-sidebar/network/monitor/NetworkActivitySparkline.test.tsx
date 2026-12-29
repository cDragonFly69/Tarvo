// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { NetworkActivitySparkline, NetworkActivityTimeline } from './NetworkActivitySparkline'
import { activityOf } from './network-monitor-presentation'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('returns stable bucket references for repeated reads including missing activity', () => {
  const samples = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]
  expect(activityOf(samples)).toBe(samples)
  expect(activityOf(undefined)).toBe(activityOf([]))
})

it('shares one animation frame, stops offscreen, on hide and unmount, and resumes without duplicate loops', () => {
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++id, cb)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  const rows = new Set<Element>()
  let intersect: (visible: boolean) => void
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
        intersect = (visible) =>
          callback([...rows].map((target) => ({ target, isIntersecting: visible })))
      }
      observe(row: Element) {
        rows.add(row)
      }
      unobserve(row: Element) {
        rows.delete(row)
      }
      disconnect() {
        rows.clear()
      }
    }
  )
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const sampledAt = 1_800_000_000_000
  const samples = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]
  const panel = (visible: boolean) => (
    <NetworkActivityTimeline visible={visible} sampledAt={sampledAt}>
      <NetworkActivitySparkline buckets={samples} label="one" routeMode="proxied" />
      <NetworkActivitySparkline buckets={samples} label="two" routeMode="direct" />
    </NetworkActivityTimeline>
  )
  const view = render(panel(true))
  intersect!(true)
  const tick = (ms: number) => {
    expect(frames.size).toBe(1)
    const callback = frames.get(id)!
    frames.delete(id)
    callback(sampledAt + ms - performance.timeOrigin)
  }
  tick(1000)
  const lines = view.container.querySelectorAll('polyline')
  expect(lines[0].style.transform).toBe('translateX(8px)')
  tick(1500)
  expect(lines[0].style.transform).toBe('translateX(4px)')
  expect(lines[1].style.transform).toBe('translateX(4px)')
  intersect!(false)
  expect(frames.size).toBe(0)
  intersect!(true)
  visibility.mockReturnValue('hidden')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(frames.size).toBe(0)
  visibility.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  tick(1600)
  view.rerender(panel(false))
  expect(frames.size).toBe(0)
  view.rerender(panel(true))
  intersect!(true)
  tick(1700)
  view.unmount()
  expect(frames.size).toBe(0)
  expect(rows.size).toBe(0)
})

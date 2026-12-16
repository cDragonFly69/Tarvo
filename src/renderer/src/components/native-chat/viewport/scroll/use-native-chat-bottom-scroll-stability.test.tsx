// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRef } from 'react'
import type { NativeChatTranscriptSlot } from '../../conversation/slots/native-chat-transcript-slot'
import { useNativeChatTranscriptWindow } from '../virtualization/use-native-chat-transcript-window'
import { useNativeChatTranscriptScroll } from './use-native-chat-transcript-scroll'

type ScrollerFixture = {
  scrollElement: HTMLDivElement
  contentElement: HTMLDivElement
  getScrollToCalls: () => number
  getScrollTopWrites: () => number[]
  setScrollHeight: (next: number) => void
  setRawScrollTop: (next: number) => void
  fireResize: () => void
  fireRowResize: (node: Element, height: number) => void
  fireScroll: () => void
}

function makeSlots(count: number): NativeChatTranscriptSlot[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: 'message',
    turnKey: `turn-${index}`,
    activeTurnIsWorking: false,
    trailingRun: false,
    receipt: undefined,
    status: undefined,
    folded: false,
    drawsMessage: true,
    turnFolds: false,
    turnDiff: undefined,
    estimatedHeight: 100,
    message: {
      id: `m-${index}`,
      role: index % 2 === 0 ? 'user' : 'assistant',
      source: 'transcript',
      timestamp: Date.UTC(2026, 11, 8, 9, index),
      blocks: [{ type: 'text', text: `message ${index}` }]
    }
  }))
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  private readonly callback: ResizeObserverCallback
  readonly observed = new Set<Element>()

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    FakeResizeObserver.instances.push(this)
  }

  observe(target: Element): void {
    this.observed.add(target)
  }

  unobserve(target: Element): void {
    this.observed.delete(target)
  }

  disconnect(): void {
    this.observed.clear()
  }

  trigger(entries: ResizeObserverEntry[] = []): void {
    this.callback(entries, this)
  }
}

function createScroller({
  clientHeight = 700,
  scrollHeight = 5000,
  subpixelClampGap = 1.5
}: {
  clientHeight?: number
  scrollHeight?: number
  subpixelClampGap?: number
} = {}): ScrollerFixture {
  const scrollElement = document.createElement('div')
  const contentElement = document.createElement('div')
  scrollElement.append(contentElement)
  document.body.append(scrollElement)

  let currentScrollHeight = scrollHeight
  let currentScrollTop = 0
  let scrollToCalls = 0
  const scrollTopWrites: number[] = []

  const clampTop = (requested: number): number => {
    const trueMax = Math.max(0, currentScrollHeight - clientHeight - subpixelClampGap)
    return Math.max(0, Math.min(requested, trueMax))
  }

  Object.defineProperties(scrollElement, {
    clientHeight: { configurable: true, get: () => clientHeight },
    offsetHeight: { configurable: true, get: () => clientHeight },
    offsetWidth: { configurable: true, get: () => 800 },
    scrollHeight: { configurable: true, get: () => currentScrollHeight },
    scrollTop: {
      configurable: true,
      get: () => currentScrollTop,
      set: (value: number) => {
        const clamped = clampTop(value)
        currentScrollTop = clamped
        scrollTopWrites.push(clamped)
      }
    }
  })

  scrollElement.scrollTo = ((options?: ScrollToOptions | number, y?: number) => {
    scrollToCalls += 1
    const top = typeof options === 'number' ? (y ?? 0) : (options?.top ?? 0)
    const clamped = clampTop(top)
    currentScrollTop = clamped
    scrollTopWrites.push(clamped)
  }) as typeof scrollElement.scrollTo

  return {
    scrollElement,
    contentElement,
    getScrollToCalls: () => scrollToCalls,
    getScrollTopWrites: () => scrollTopWrites,
    setScrollHeight: (next: number) => {
      currentScrollHeight = next
      currentScrollTop = clampTop(currentScrollTop)
    },
    setRawScrollTop: (next: number) => {
      currentScrollTop = clampTop(next)
    },
    fireResize: () => {
      for (const observer of FakeResizeObserver.instances) {
        if (observer.observed.has(scrollElement) || observer.observed.has(contentElement)) {
          observer.trigger()
        }
      }
    },
    fireRowResize: (node: Element, height: number) => {
      const entry = {
        target: node,
        borderBoxSize: [{ blockSize: height, inlineSize: 800 }]
      } as unknown as ResizeObserverEntry
      for (const observer of FakeResizeObserver.instances) {
        if (observer.observed.has(node)) {
          observer.trigger([entry])
        }
      }
    },
    fireScroll: () => {
      scrollElement.dispatchEvent(new Event('scroll'))
    }
  }
}

function useTranscriptScrollHarness({
  scrollElement,
  contentElement,
  slots,
  onLeaveEnd,
  onReturnToEnd
}: {
  scrollElement: HTMLDivElement
  contentElement: HTMLDivElement
  slots: readonly NativeChatTranscriptSlot[]
  onLeaveEnd?: () => void
  onReturnToEnd?: (reason?: 'send') => void
}) {
  const scrollRef = useRef<HTMLDivElement | null>(scrollElement)
  const contentRef = useRef<HTMLDivElement | null>(contentElement)
  const followingRef = useRef(true)
  const windowState = useNativeChatTranscriptWindow({
    scrollRef,
    followingRef,
    slots,
    isVisible: true,
    revealIndex: -1
  })
  const scrollState = useNativeChatTranscriptScroll({
    scrollRef,
    contentRef,
    followingRef,
    itemCount: slots.length,
    isWorking: false,
    showsTailRow: false,
    isVisible: true,
    alignToViewportTop: windowState.alignToViewportTop,
    isAlignPending: windowState.isAlignPending,
    scrollToEnd: windowState.scrollToEnd,
    restoreScrollOffset: windowState.restoreScrollOffset,
    consumeProgrammaticScroll: windowState.consumeProgrammaticScroll,
    reconcileReaderScroll: windowState.reconcileReaderScroll,
    onLeaveEnd,
    onReturnToEnd
  })
  return { followingRef, windowState, scrollState }
}

describe('native chat bottom-scroll stability invariants', () => {
  let rafQueue: FrameRequestCallback[] = []
  let nextRafId = 1

  beforeEach(() => {
    vi.useFakeTimers()
    FakeResizeObserver.instances = []
    rafQueue = []
    nextRafId = 1
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return nextRafId++
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  })

  afterEach(() => {
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function flushFrames(rounds = 3): void {
    for (let round = 0; round < rounds; round += 1) {
      const pending = rafQueue.splice(0)
      for (const callback of pending) {
        callback(performance.now())
      }
    }
  }

  function dispatchReactScroll(
    scroller: ScrollerFixture,
    onScroll: (event: React.UIEvent<HTMLDivElement>) => void
  ): void {
    const event = new Event('scroll')
    scroller.scrollElement.dispatchEvent(event)
    onScroll({ nativeEvent: event } as React.UIEvent<HTMLDivElement>)
  }

  it('stays quiescent at a sub-pixel clamped bottom and pins streaming growth monotonically without virtual-core reconcile loops', () => {
    const scroller = createScroller({
      clientHeight: 700,
      scrollHeight: 5000,
      subpixelClampGap: 1.5
    })
    const slots = makeSlots(40)
    renderHook(() =>
      useTranscriptScrollHarness({
        scrollElement: scroller.scrollElement,
        contentElement: scroller.contentElement,
        slots
      })
    )

    // Initial mount pins to clamped bottom (5000 - 700 - 1.5 = 4298.5) without starting a scrollTo loop.
    expect(scroller.scrollElement.scrollTop).toBe(4298.5)
    expect(scroller.getScrollToCalls()).toBe(0)

    const writesAfterMount = scroller.getScrollTopWrites().length
    act(() => {
      scroller.fireResize()
      scroller.fireResize()
      flushFrames(4)
    })
    expect(scroller.getScrollTopWrites().length).toBe(writesAfterMount)
    expect(scroller.getScrollToCalls()).toBe(0)

    // Streaming growth advances scrollTop once per chunk without oscillating backward.
    act(() => {
      scroller.setScrollHeight(5024)
      scroller.fireResize()
      scroller.setScrollHeight(5048)
      scroller.fireResize()
      flushFrames(4)
    })
    expect(scroller.scrollElement.scrollTop).toBe(4346.5)
    expect(scroller.getScrollTopWrites().slice(writesAfterMount)).toEqual([4322.5, 4346.5])
    expect(scroller.getScrollToCalls()).toBe(0)
  })

  it('tracks high-frequency streaming growth monotonically without reverse pin or scrollTo loops', () => {
    const scroller = createScroller({
      clientHeight: 700,
      scrollHeight: 5000,
      subpixelClampGap: 0.75
    })
    const slots = makeSlots(40)
    const { result } = renderHook(() =>
      useTranscriptScrollHarness({
        scrollElement: scroller.scrollElement,
        contentElement: scroller.contentElement,
        slots
      })
    )
    act(() => {
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
    })
    const writes = scroller.getScrollTopWrites().length
    const gaps: number[] = []
    const tops: number[] = []
    act(() => {
      for (let chunk = 1; chunk <= 120; chunk += 1) {
        scroller.setScrollHeight(5000 + chunk * 24)
        scroller.fireResize()
        dispatchReactScroll(scroller, result.current.scrollState.onScroll)
        tops.push(scroller.scrollElement.scrollTop)
        gaps.push(scroller.scrollElement.scrollHeight - scroller.scrollElement.scrollTop - 700)
      }
      flushFrames(2)
    })
    const streamedWrites = scroller.getScrollTopWrites().slice(writes)
    expect(streamedWrites).toEqual(tops)
    expect(tops.every((top, index) => index === 0 || top > tops[index - 1]!)).toBe(true)
    expect(Math.max(...gaps)).toBeLessThanOrEqual(0.75)
    expect(scroller.scrollElement.scrollTop).toBe(5000 + 120 * 24 - 700 - 0.75)
    expect(result.current.followingRef.current).toBe(true)
    expect(scroller.getScrollToCalls()).toBe(0)
  })

  it('does not pull scrollTop upward when an above-fold row shrinks while following the bottom', () => {
    const scroller = createScroller({ clientHeight: 700, scrollHeight: 5000, subpixelClampGap: 1 })
    const slots = makeSlots(40)
    const { result } = renderHook(() =>
      useTranscriptScrollHarness({
        scrollElement: scroller.scrollElement,
        contentElement: scroller.contentElement,
        slots
      })
    )

    // Drain initial scroll event so virtualizer.scrollOffset syncs to 4299.
    act(() => {
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
    })
    expect(scroller.scrollElement.scrollTop).toBe(4299)

    // Mount an above-fold row (index 2, end ~340 <= 4299) and measure it shorter than its 100px estimate.
    const aboveRow = document.createElement('div')
    aboveRow.dataset.index = '2'
    Object.defineProperty(aboveRow, 'offsetHeight', { configurable: true, get: () => 40 })
    scroller.contentElement.append(aboveRow)

    act(() => {
      result.current.windowState.measureRow(aboveRow)
      scroller.fireRowResize(aboveRow, 40)
      flushFrames(3)
    })
    expect(scroller.scrollElement.scrollTop).toBe(4299)
    expect(scroller.getScrollToCalls()).toBe(0)
  })

  it('keeps a reader detached through a passive clamp and renewed streaming growth', () => {
    const scroller = createScroller({ subpixelClampGap: 0 })
    const slots = makeSlots(40)
    const { result } = renderHook(() => useTranscriptScrollHarness({ ...scroller, slots }))
    const { scrollState } = result.current
    act(() => {
      dispatchReactScroll(scroller, scrollState.onScroll)
      scrollState.readerLeavesEnd()
      scroller.setRawScrollTop(3900)
      dispatchReactScroll(scroller, scrollState.onScroll)
      scroller.setScrollHeight(4500)
      scroller.fireResize()
      dispatchReactScroll(scroller, scrollState.onScroll)
      scroller.setScrollHeight(5100)
      scroller.fireResize()
    })
    expect(result.current.followingRef.current).toBe(false)
    expect(scroller.scrollElement.scrollTop).toBe(3800)
    act(() => {
      scroller.setRawScrollTop(4400)
      dispatchReactScroll(scroller, scrollState.onScroll)
    })
    expect(result.current.followingRef.current).toBe(true)
  })

  it('does not call element.scrollTo on upward leave-end from the bottom and defers scroll returnToEnd until momentum settles', () => {
    const scroller = createScroller({ clientHeight: 700, scrollHeight: 5000, subpixelClampGap: 1 })
    const slots = makeSlots(40)
    const onReturnToEnd = vi.fn()
    const { result } = renderHook(() =>
      useTranscriptScrollHarness({
        scrollElement: scroller.scrollElement,
        contentElement: scroller.contentElement,
        slots,
        onReturnToEnd
      })
    )

    // Drain initial programmatic scroll echo from mount.
    act(() => {
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
    })

    // Detaching at the bottom when no jump reconcile is active must not interrupt native wheel scroll via scrollTo.
    act(() => {
      result.current.scrollState.readerLeavesEnd()
      flushFrames(3)
    })
    expect(result.current.followingRef.current).toBe(false)
    expect(scroller.getScrollToCalls()).toBe(0)

    // Reader scrolls up into history, then returns to the bottom: returnToEnd waits for scroll settle.
    act(() => {
      scroller.setRawScrollTop(3800)
      result.current.scrollState.recordReaderScroll()
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
      scroller.setRawScrollTop(4299)
      result.current.scrollState.recordReaderScroll()
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
    })
    expect(result.current.followingRef.current).toBe(true)
    expect(onReturnToEnd).not.toHaveBeenCalled()

    // Another bounce-up before settle cancels the pending trim.
    act(() => {
      vi.advanceTimersByTime(100)
      result.current.scrollState.readerLeavesEnd()
      vi.advanceTimersByTime(300)
    })
    expect(onReturnToEnd).not.toHaveBeenCalled()

    // Returning again and resting past the settle window fires onReturnToEnd once.
    act(() => {
      scroller.setRawScrollTop(4200)
      result.current.scrollState.recordReaderScroll()
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
      scroller.setRawScrollTop(4299)
      result.current.scrollState.recordReaderScroll()
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
      vi.advanceTimersByTime(180)
    })
    expect(onReturnToEnd).toHaveBeenCalledTimes(1)
  })

  it('cancels an active index alignment on reader takeover without writing DOM scrollTo or snapping back', () => {
    const scroller = createScroller({ clientHeight: 700, scrollHeight: 5000, subpixelClampGap: 0 })
    const slots = makeSlots(40)
    const { result } = renderHook(() =>
      useTranscriptScrollHarness({
        scrollElement: scroller.scrollElement,
        contentElement: scroller.contentElement,
        slots
      })
    )

    const aboveRow = document.createElement('div')
    aboveRow.dataset.index = '0'
    Object.defineProperty(aboveRow, 'offsetHeight', { configurable: true, get: () => 100 })
    const targetRow = document.createElement('div')
    targetRow.dataset.index = '5'
    scroller.contentElement.append(aboveRow, targetRow)

    act(() => {
      result.current.windowState.measureRow(aboveRow)
      result.current.scrollState.scrollMessageToTop(targetRow)
    })
    const callsAfterJump = scroller.getScrollToCalls()
    expect(callsAfterJump).toBeGreaterThan(0)

    // Reader takes over and scrolls elsewhere before the jump settles: rebase makes zero DOM scrollTo calls.
    act(() => {
      scroller.setRawScrollTop(1200)
      dispatchReactScroll(scroller, result.current.scrollState.onScroll)
      result.current.windowState.reconcileReaderScroll(true)
      flushFrames(5)
    })
    expect(scroller.scrollElement.scrollTop).toBe(1200)
    expect(scroller.getScrollToCalls()).toBe(callsAfterJump)

    // Later above-fold row growth anchors the reader's view (+120 -> 1320) instead of snapping back to index 5 (720).
    act(() => {
      scroller.fireRowResize(aboveRow, 220)
      flushFrames(5)
    })
    expect(scroller.scrollElement.scrollTop).toBe(1320)
  })
})

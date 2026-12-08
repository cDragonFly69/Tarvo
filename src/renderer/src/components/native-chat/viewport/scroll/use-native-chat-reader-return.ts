import { useCallback, useEffect, useRef } from 'react'
import {
  geometryOf,
  hasMeasurableViewport,
  isNearBottom,
  type ScrollGeometry
} from './native-chat-autoscroll'

const READER_RETURN_SETTLE_MS = 180

/** Browser clamps also scroll; only a reader's movement may release browsed history. */
export function useNativeChatReaderReturn(
  scrollRef: React.RefObject<HTMLElement | null>,
  followingRef: React.RefObject<boolean>,
  previousGeometryRef: React.RefObject<ScrollGeometry | null>,
  onReturnToEnd?: (reason?: 'send') => void
) {
  const input = useRef(false)
  const isVisibleRef = useRef(true)
  const returnToEndTimerRef = useRef<number | null>(null)
  const cancelPendingReturnToEnd = useCallback(() => {
    if (returnToEndTimerRef.current !== null) {
      window.clearTimeout(returnToEndTimerRef.current)
      returnToEndTimerRef.current = null
    }
  }, [])
  // Wait for trackpad momentum to finish before trimming prepended older pages at the bottom edge.
  const scheduleReturnToEnd = useCallback(() => {
    if (!onReturnToEnd) {
      return
    }
    cancelPendingReturnToEnd()
    returnToEndTimerRef.current = window.setTimeout(() => {
      returnToEndTimerRef.current = null
      if (isVisibleRef.current && followingRef.current) {
        onReturnToEnd()
      }
    }, READER_RETURN_SETTLE_MS)
  }, [cancelPendingReturnToEnd, followingRef, onReturnToEnd])
  useEffect(() => cancelPendingReturnToEnd, [cancelPendingReturnToEnd])

  const recordReaderScroll = useCallback(() => {
    input.current = true
  }, [])
  const observeGeometry = useCallback(
    (geometry: ScrollGeometry, programmatic: boolean): ScrollGeometry | null => {
      const previous = previousGeometryRef.current
      previousGeometryRef.current = geometry
      if (
        !previous ||
        geometry.clientHeight !== previous.clientHeight ||
        (!programmatic && geometry.scrollHeight < previous.scrollHeight)
      ) {
        input.current = false
        return null
      }
      return previous
    },
    [previousGeometryRef]
  )
  const observeVisibility = useCallback(
    (isVisible: boolean, revealed: boolean) => {
      isVisibleRef.current = isVisible
      if (!isVisible) {
        if (returnToEndTimerRef.current !== null) {
          cancelPendingReturnToEnd()
          if (followingRef.current) {
            onReturnToEnd?.()
          }
        }
        input.current = false
        previousGeometryRef.current = null
      } else if (revealed || previousGeometryRef.current === null) {
        input.current = false
        const element = scrollRef.current
        previousGeometryRef.current = hasMeasurableViewport(element) ? geometryOf(element) : null
      }
    },
    [cancelPendingReturnToEnd, followingRef, onReturnToEnd, previousGeometryRef, scrollRef]
  )
  const observeResize = useCallback(
    (geometry: ScrollGeometry) => {
      const previous = previousGeometryRef.current
      // A moved offset still owes its classified scroll event, including measurement compensation.
      if (previous && geometry.scrollTop !== previous.scrollTop) {
        return
      }
      observeGeometry(geometry, false)
    },
    [observeGeometry, previousGeometryRef]
  )
  const performApplicationScroll = useCallback(
    (write: () => void) => {
      const element = scrollRef.current
      const previous = element?.scrollTop
      write()
      // A no-op pin leaves pending native movement for its classified scroll event.
      if (hasMeasurableViewport(element) && element.scrollTop !== previous) {
        observeGeometry(geometryOf(element), true)
      }
    },
    [observeGeometry, scrollRef]
  )
  const readerReturned = useCallback(
    (geometry: ScrollGeometry, programmatic: boolean): boolean => {
      const start = observeGeometry(geometry, programmatic)
      if (
        !start ||
        !input.current ||
        programmatic ||
        !followingRef.current ||
        geometry.scrollTop <= start.scrollTop
      ) {
        return false
      }
      input.current = false
      return true
    },
    [followingRef, observeGeometry]
  )
  const settleReaderReturn = useCallback(
    (geometry: ScrollGeometry, programmatic: boolean) => {
      if (readerReturned(geometry, programmatic)) {
        scheduleReturnToEnd()
      } else if (returnToEndTimerRef.current !== null) {
        if (followingRef.current) {
          scheduleReturnToEnd()
        } else {
          cancelPendingReturnToEnd()
        }
      }
    },
    [cancelPendingReturnToEnd, followingRef, readerReturned, scheduleReturnToEnd]
  )
  const returnToEndImmediately = useCallback(
    (reason?: 'send') => {
      cancelPendingReturnToEnd()
      onReturnToEnd?.(reason)
    },
    [cancelPendingReturnToEnd, onReturnToEnd]
  )
  const readerAtEnd = useCallback(
    (threshold?: number) => {
      const element = scrollRef.current
      return (
        followingRef.current ||
        (hasMeasurableViewport(element) && isNearBottom(geometryOf(element), threshold))
      )
    },
    [followingRef, scrollRef]
  )
  const isFollowingEnd = useCallback(() => followingRef.current, [followingRef])
  return {
    recordReaderScroll,
    settleReaderReturn,
    returnToEndImmediately,
    cancelPendingReturnToEnd,
    readerAtEnd,
    isFollowingEnd,
    observeVisibility,
    observeResize,
    performApplicationScroll
  }
}

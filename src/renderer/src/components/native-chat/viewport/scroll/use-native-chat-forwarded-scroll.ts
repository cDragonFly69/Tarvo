import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  geometryOf,
  hasMeasurableViewport,
  isNearBottom,
  NATIVE_CHAT_FOLLOW_REARM_PX,
  readerGestureDirection,
  type ReaderGesture,
  type ScrollGeometry
} from './native-chat-autoscroll'

/** Coordinates cross-frame scroll gestures forwarded from embedded visual surfaces with end-following. */
export function useNativeChatForwardedScroll({
  scrollRef,
  followingRef,
  isVisibleRef,
  previousGeometryRef,
  isAlignPending,
  reconcileReaderScroll,
  performApplicationScroll,
  scrollToEnd,
  onDetach
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  followingRef: RefObject<boolean>
  isVisibleRef: RefObject<boolean>
  previousGeometryRef: RefObject<ScrollGeometry | null>
  isAlignPending: () => boolean
  reconcileReaderScroll: (isTakingOver: boolean) => void
  performApplicationScroll: (write: () => void) => void
  scrollToEnd: () => void
  onDetach: () => void
}) {
  const inputRef = useRef(false)
  const movementRef = useRef(false)
  const deferredPinRef = useRef(false)
  const frameRef = useRef<number | null>(null)

  const clear = useCallback(() => {
    inputRef.current = false
    movementRef.current = false
    deferredPinRef.current = false
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
  }, [])

  const invalidate = useCallback(() => {
    inputRef.current = false
    movementRef.current = false
    // A cancelled gesture still owes the following reader any growth held for it.
    if (!deferredPinRef.current) {
      clear()
    }
  }, [clear])

  const expire = useCallback(() => {
    if (frameRef.current === null) {
      // A scroll and its cross-frame input report may arrive in either order.
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = window.requestAnimationFrame(() => {
          const resumePin = deferredPinRef.current && followingRef.current
          clear()
          if (resumePin && isVisibleRef.current && hasMeasurableViewport(scrollRef.current)) {
            performApplicationScroll(scrollToEnd)
          }
        })
      })
    }
  }, [clear, followingRef, isVisibleRef, performApplicationScroll, scrollRef, scrollToEnd])
  useEffect(() => clear, [clear])

  const observeMovement = useCallback(
    (geometry: ScrollGeometry, programmatic: boolean) => {
      const previous = previousGeometryRef.current
      if (!followingRef.current) {
        clear()
        return
      }
      if (programmatic || isAlignPending()) {
        invalidate()
        return
      }
      if (
        !previous ||
        geometry.scrollHeight - geometry.clientHeight <
          previous.scrollHeight - previous.clientHeight
      ) {
        return
      }
      if (
        geometry.scrollTop < previous.scrollTop &&
        !isNearBottom(geometry, NATIVE_CHAT_FOLLOW_REARM_PX)
      ) {
        movementRef.current = true
        expire()
      } else if (geometry.scrollTop > previous.scrollTop) {
        invalidate()
      }
      if (inputRef.current && movementRef.current) {
        clear()
        onDetach()
      }
    },
    [clear, expire, followingRef, invalidate, isAlignPending, onDetach, previousGeometryRef]
  )

  const reportGesture = useCallback(
    (gesture: ReaderGesture) => {
      const element = scrollRef.current
      if (!followingRef.current || !isVisibleRef.current || !hasMeasurableViewport(element)) {
        clear()
        return
      }
      if (gesture.kind !== 'touch-drag' && readerGestureDirection(gesture) >= 0) {
        invalidate()
        return
      }
      inputRef.current = true
      expire()
      if (movementRef.current && !isNearBottom(geometryOf(element), NATIVE_CHAT_FOLLOW_REARM_PX)) {
        clear()
        onDetach()
      } else {
        movementRef.current = false
        reconcileReaderScroll(true)
      }
    },
    [
      clear,
      expire,
      followingRef,
      invalidate,
      isVisibleRef,
      onDetach,
      reconcileReaderScroll,
      scrollRef
    ]
  )

  const deferPinIfPending = useCallback(() => {
    if (inputRef.current || movementRef.current) {
      deferredPinRef.current = true
      return true
    }
    return false
  }, [])

  return useMemo(
    () => ({ clear, observeMovement, reportGesture, deferPinIfPending }),
    [clear, deferPinIfPending, observeMovement, reportGesture]
  )
}

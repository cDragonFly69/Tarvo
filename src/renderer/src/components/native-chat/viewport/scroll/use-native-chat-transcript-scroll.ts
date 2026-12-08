import { useNativeChatViewDisconnect } from '../../pane/ownership/use-native-chat-view-disconnect'
import { useNativeChatForwardedScroll } from './use-native-chat-forwarded-scroll'
import { useNativeChatReaderReturn } from './use-native-chat-reader-return'
import { useNativeChatTranscriptResize } from './use-native-chat-transcript-resize'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { UIEventHandler } from 'react'
import {
  distanceFromBottom,
  geometryOf,
  hasMeasurableViewport,
  NATIVE_CHAT_FOLLOW_REARM_PX,
  nextFollowingEnd,
  shouldShowJumpToLatest,
  type ScrollGeometry
} from './native-chat-autoscroll'
import type {
  NativeChatTranscriptScroll,
  NativeChatTranscriptScrollOptions
} from './native-chat-transcript-scroll-types'
import type { NativeChatAlignEdge } from '../virtualization/use-native-chat-viewport-align'

export function useNativeChatTranscriptScroll({
  scrollRef,
  contentRef,
  followingRef: sharedFollowingRef,
  itemCount,
  isWorking,
  showsTailRow,
  isVisible,
  alignToViewportTop,
  isAlignPending,
  scrollToEnd,
  restoreScrollOffset,
  consumeProgrammaticScroll,
  reconcileReaderScroll,
  onLeaveEnd,
  onReturnToEnd
}: NativeChatTranscriptScrollOptions): NativeChatTranscriptScroll {
  const [showJump, setShowJump] = useState(false)
  const internalFollowingRef = useRef(true)
  const followingRef = sharedFollowingRef ?? internalFollowingRef
  const previousGeometryRef = useRef<ScrollGeometry | null>(null)
  const readerReturn = useNativeChatReaderReturn(
    scrollRef,
    followingRef,
    previousGeometryRef,
    onReturnToEnd
  )
  const {
    performApplicationScroll,
    observeVisibility,
    readerAtEnd,
    settleReaderReturn,
    returnToEndImmediately,
    cancelPendingReturnToEnd
  } = readerReturn
  const detachedScrollTopRef = useRef<number | null>(null)
  const isVisibleRef = useRef(isVisible)
  const previousIsVisibleRef = useRef(isVisible)
  const previousDistanceFromEndRef = useRef(Number.POSITIVE_INFINITY)

  const syncScrollState = useCallback((): ScrollGeometry | null => {
    const element = scrollRef.current
    if (!isVisibleRef.current || !hasMeasurableViewport(element)) {
      return null
    }
    const geometry = geometryOf(element)
    detachedScrollTopRef.current = followingRef.current ? null : geometry.scrollTop
    setShowJump(shouldShowJumpToLatest(followingRef.current, geometry))
    return geometry
  }, [followingRef, scrollRef])

  const detachFromEnd = useCallback(() => {
    cancelPendingReturnToEnd()
    followingRef.current = false
    onLeaveEnd?.()
    const element = scrollRef.current
    if (element) {
      previousDistanceFromEndRef.current = distanceFromBottom(geometryOf(element))
    }
    // Replace a pending virtualizer target before the browser applies the gesture.
    reconcileReaderScroll(true)
    syncScrollState()
  }, [
    cancelPendingReturnToEnd,
    followingRef,
    onLeaveEnd,
    reconcileReaderScroll,
    scrollRef,
    syncScrollState
  ])

  const forwarded = useNativeChatForwardedScroll({
    scrollRef,
    followingRef,
    isVisibleRef,
    previousGeometryRef,
    isAlignPending,
    reconcileReaderScroll,
    performApplicationScroll,
    scrollToEnd,
    onDetach: detachFromEnd
  })
  const {
    clear: clearForwardedScroll,
    observeMovement,
    reportGesture: forwardedGesture
  } = forwarded

  const readerLeavesEnd = useCallback(() => {
    clearForwardedScroll()
    detachFromEnd()
  }, [clearForwardedScroll, detachFromEnd])

  const onScroll = useCallback<UIEventHandler<HTMLDivElement>>(
    (event) => {
      const element = scrollRef.current
      if (!isVisibleRef.current || !hasMeasurableViewport(element)) {
        return
      }
      const geometry = geometryOf(element)
      const programmatic = consumeProgrammaticScroll(event.nativeEvent, previousGeometryRef.current)
      observeMovement(geometry, programmatic)
      followingRef.current = nextFollowingEnd({
        following: followingRef.current,
        programmatic,
        geometry,
        previousDistanceFromEnd: previousDistanceFromEndRef.current,
        settling: isAlignPending()
      })
      reconcileReaderScroll(false)
      previousDistanceFromEndRef.current = distanceFromBottom(geometry)
      syncScrollState()
      settleReaderReturn(geometry, programmatic)
    },
    [
      consumeProgrammaticScroll,
      followingRef,
      isAlignPending,
      observeMovement,
      reconcileReaderScroll,
      scrollRef,
      settleReaderReturn,
      syncScrollState
    ]
  )

  const scrollToEndWhenMeasurable = useCallback(() => {
    if (isVisibleRef.current && hasMeasurableViewport(scrollRef.current)) {
      if (forwarded.deferPinIfPending()) {
        return
      }
      clearForwardedScroll()
      performApplicationScroll(scrollToEnd)
    }
  }, [clearForwardedScroll, forwarded, performApplicationScroll, scrollRef, scrollToEnd])

  const scrollToBottom = useCallback(
    (reason?: 'send') => {
      if (!isVisibleRef.current) {
        return
      }
      clearForwardedScroll()
      followingRef.current = true
      scrollToEndWhenMeasurable()
      setShowJump(false)
      returnToEndImmediately(reason)
    },
    [clearForwardedScroll, followingRef, returnToEndImmediately, scrollToEndWhenMeasurable]
  )

  const scrollMessageToTop = useCallback(
    (element: HTMLElement, edge?: NativeChatAlignEdge) => {
      cancelPendingReturnToEnd()
      clearForwardedScroll()
      followingRef.current = false
      onLeaveEnd?.()
      alignToViewportTop(element, edge)
    },
    [alignToViewportTop, cancelPendingReturnToEnd, clearForwardedScroll, followingRef, onLeaveEnd]
  )

  useNativeChatViewDisconnect(() => {
    cancelPendingReturnToEnd()
    previousIsVisibleRef.current = isVisibleRef.current = false
    observeVisibility(false, false)
  })

  useLayoutEffect(() => {
    if (isVisible !== previousIsVisibleRef.current) {
      clearForwardedScroll()
    }
    const revealed = isVisible && !previousIsVisibleRef.current
    isVisibleRef.current = isVisible
    previousIsVisibleRef.current = isVisible
    observeVisibility(isVisible, revealed)
    if (!isVisible) {
      return
    }
    if (!followingRef.current) {
      if (revealed) {
        if (detachedScrollTopRef.current !== null) {
          const offset = detachedScrollTopRef.current
          performApplicationScroll(() => restoreScrollOffset(offset))
        }
        followingRef.current = readerAtEnd(NATIVE_CHAT_FOLLOW_REARM_PX)
      }
      syncScrollState()
      return
    }
    scrollToEndWhenMeasurable()
  }, [
    clearForwardedScroll,
    followingRef,
    isVisible,
    itemCount,
    isWorking,
    performApplicationScroll,
    readerAtEnd,
    observeVisibility,
    restoreScrollOffset,
    showsTailRow,
    scrollToEndWhenMeasurable,
    syncScrollState
  ])

  useNativeChatTranscriptResize({
    scrollRef,
    contentRef,
    isVisibleRef,
    observeResize: readerReturn.observeResize,
    followingRef,
    scrollToEndWhenMeasurable,
    syncScrollState
  })

  return {
    showJump,
    recordReaderScroll: readerReturn.recordReaderScroll,
    onScroll,
    scrollToBottom,
    readerAtEnd: readerReturn.readerAtEnd,
    scrollMessageToTop,
    readerLeavesEnd,
    isFollowingEnd: readerReturn.isFollowingEnd,
    forwardedGesture
  }
}

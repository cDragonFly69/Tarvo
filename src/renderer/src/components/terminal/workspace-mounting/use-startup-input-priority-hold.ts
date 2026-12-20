import { useEffect, useRef, useState } from 'react'
import { findPrimaryTypingInput } from '@/startup/startup-time-to-type-readiness'
import { notifyRendererInputReadyOnce } from '@/startup/use-renderer-input-ready-signal'

/** Safety bound in case the active surface never exposes a focusable typing input. */
export const STARTUP_INPUT_PRIORITY_FALLBACK_MS = 2_000

/** Keeps hidden sibling terminal panes unmounted until the active input can accept typing or the fallback fires. */
export function useStartupInputPriorityHold(
  gateOpen: boolean,
  activeTabType: string | null
): boolean {
  const [held, setHeld] = useState(true)
  const activeTabTypeRef = useRef(activeTabType)
  const holdStartedAtRef = useRef<number | null>(null)
  useEffect(() => {
    activeTabTypeRef.current = activeTabType
  }, [activeTabType])
  useEffect(() => {
    if (!gateOpen || !held) {
      return
    }
    const holdStartedAt = holdStartedAtRef.current ?? Date.now()
    holdStartedAtRef.current = holdStartedAt
    let released = false
    let scheduledCheck: number | null = null
    const cancelScheduledCheck = (): void => {
      if (scheduledCheck === null) {
        return
      }
      if (typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(scheduledCheck)
      } else {
        window.clearTimeout(scheduledCheck)
      }
      scheduledCheck = null
    }
    const release = (): void => {
      if (released) {
        return
      }
      released = true
      setHeld(false)
    }
    const check = (): boolean => {
      if (released || !findPrimaryTypingInput(document, activeTabTypeRef.current)) {
        return false
      }
      notifyRendererInputReadyOnce()
      release()
      return true
    }
    const scheduleCheck = (): void => {
      if (released || scheduledCheck !== null) {
        return
      }
      if (typeof window.requestAnimationFrame === 'function') {
        scheduledCheck = window.requestAnimationFrame(() => {
          scheduledCheck = null
          if (!released) {
            check()
          }
        })
        return
      }
      scheduledCheck = window.setTimeout(() => {
        scheduledCheck = null
        if (!released) {
          check()
        }
      }, 0)
    }
    if (check()) {
      return
    }
    const observer = new MutationObserver(scheduleCheck)
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'inert',
        'disabled',
        'contenteditable',
        'aria-hidden',
        'hidden',
        'class',
        'style'
      ]
    })
    document.addEventListener('focusin', check, true)
    window.addEventListener('resize', scheduleCheck)
    const remainingMs = Math.max(
      0,
      STARTUP_INPUT_PRIORITY_FALLBACK_MS - (Date.now() - holdStartedAt)
    )
    const fallback = window.setTimeout(release, remainingMs)
    return () => {
      released = true
      cancelScheduledCheck()
      observer.disconnect()
      document.removeEventListener('focusin', check, true)
      window.removeEventListener('resize', scheduleCheck)
      window.clearTimeout(fallback)
    }
  }, [gateOpen, held])
  return held
}
